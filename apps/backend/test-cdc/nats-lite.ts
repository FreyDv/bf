// The few calls of the JetStream API the delivery test needs, over the NATS text protocol on node:net: there is no
// NATS client among the dependencies, and a new dependency needs a decision record (ADR-005). Request and reply only;
// not a client for the application.
import { randomUUID } from 'node:crypto';
import { connect as tcp, type Socket } from 'node:net';

export interface StoredMessage {
  readonly subject: string;
  readonly seq: number;
  readonly data: string;
  readonly headers: Record<string, string>;
}

interface ApiError {
  readonly code: number;
  readonly err_code: number;
  readonly description: string;
}

// Plain fields, no parameter properties: node runs this file by stripping types, which allows erasable syntax only.
export class JetStreamApiError extends Error {
  readonly subject: string;
  readonly error: ApiError;

  constructor(subject: string, error: ApiError) {
    super(`${subject}: ${error.description} (${error.err_code})`);
    this.subject = subject;
    this.error = error;
  }
}

/** One connection; `request` sends a JSON body to a subject and resolves with the JSON reply. */
export class NatsLite {
  private buffer = Buffer.alloc(0);
  private readonly waiting = new Map<string, (payload: Buffer) => void>();
  private ready!: () => void;
  private readonly inbox = `_INBOX.${randomUUID().replaceAll('-', '')}`;

  private readonly socket: Socket;

  private constructor(socket: Socket) {
    this.socket = socket;
    socket.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, Buffer.from(chunk)]);
      this.drain();
    });
  }

  static async connect(url: string): Promise<NatsLite> {
    const { hostname, port } = new URL(url);
    const socket = tcp({ host: hostname, port: Number(port || 4222) });
    const nats = new NatsLite(socket);
    const pong = new Promise<void>((resolve) => (nats.ready = resolve));
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });
    socket.write(
      `CONNECT {"verbose":false,"pedantic":false,"headers":true,"no_responders":true}\r\nSUB ${nats.inbox}.* 1\r\nPING\r\n`,
    );
    await pong;
    return nats;
  }

  async request<T>(subject: string, body: unknown = {}): Promise<T> {
    const id = randomUUID().replaceAll('-', '');
    const payload = Buffer.from(JSON.stringify(body));
    const reply = new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error(`${subject}: no reply in 5 s`));
      }, 5000);
      this.waiting.set(id, (data) => {
        clearTimeout(timer);
        resolve(data);
      });
    });
    this.socket.write(`PUB ${subject} ${this.inbox}.${id} ${payload.length}\r\n`);
    this.socket.write(Buffer.concat([payload, Buffer.from('\r\n')]));
    const data = await reply;
    if (data.length === 0) throw new Error(`${subject}: no responders`);
    const json = JSON.parse(data.toString('utf8')) as T & { error?: ApiError };
    if (json.error) throw new JetStreamApiError(subject, json.error);
    return json;
  }

  /** The last message of a subject in a stream, or undefined when the stream holds none. */
  async lastMessage(stream: string, subject: string): Promise<StoredMessage | undefined> {
    try {
      const { message } = await this.request<{
        message: { subject: string; seq: number; data?: string; hdrs?: string };
      }>(`$JS.API.STREAM.MSG.GET.${stream}`, { last_by_subj: subject });
      return {
        subject: message.subject,
        seq: message.seq,
        data: Buffer.from(message.data ?? '', 'base64').toString('utf8'),
        headers: parseHeaders(Buffer.from(message.hdrs ?? '', 'base64').toString('utf8')),
      };
    } catch (error) {
      if (error instanceof JetStreamApiError && error.error.err_code === 10037) return undefined;
      throw error;
    }
  }

  close(): void {
    this.socket.end();
  }

  private drain(): void {
    for (;;) {
      const end = this.buffer.indexOf('\r\n');
      if (end < 0) return;
      const line = this.buffer.subarray(0, end).toString('utf8');
      const [op, ...args] = line.split(' ');
      if (op === 'PING') {
        this.socket.write('PONG\r\n');
      } else if (op === 'PONG') {
        this.ready();
      } else if (op === 'MSG' || op === 'HMSG') {
        // MSG <subject> <sid> [reply] <bytes>; HMSG <subject> <sid> [reply] <header bytes> <total bytes>.
        const total = Number(args[args.length - 1]);
        const headerBytes = op === 'HMSG' ? Number(args[args.length - 2]) : 0;
        const start = end + 2;
        if (this.buffer.length < start + total + 2) return;
        const body = this.buffer.subarray(start + headerBytes, start + total);
        const id = args[0]!.slice(this.inbox.length + 1);
        this.waiting.get(id)?.(Buffer.from(body));
        this.waiting.delete(id);
        this.buffer = this.buffer.subarray(start + total + 2);
        continue;
      } else if (op === '-ERR') {
        throw new Error(`nats: ${line}`);
      }
      this.buffer = this.buffer.subarray(end + 2);
    }
  }
}

function parseHeaders(block: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of block.split('\r\n').slice(1)) {
    const at = line.indexOf(':');
    if (at > 0) headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return headers;
}
