import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
  UnprocessableEntityException,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import { Auth0HookExceptionFilter } from '../../auth0-hook.filter.js';
import { Auth0HookGuard } from '../../auth0-hook.guard.js';
import { hookRefusal, hookValidation } from '../../dtos/auth0-hook-error.response.dto.js';
import { RecordLogin } from './record-login.command.js';
import { RecordLoginRequest } from './record-login.request.dto.js';

/** POST /api/auth0/login, called by the Auth0 Action `cp-login` (specs/customer-access). */
@Controller('auth0')
@UseGuards(Auth0HookGuard)
@UseFilters(Auth0HookExceptionFilter)
export class RecordLoginController {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  @Post('login')
  @HttpCode(204)
  async recordLogin(@Body() body: unknown): Promise<void> {
    const request = RecordLoginRequest.safeParse(body);
    if (!request.success) throw new BadRequestException(hookValidation(request.error.issues));

    const { eventId, auth0UserId, email, emailVerified, connection, ip, userAgent, occurredAt } =
      request.data;
    const result = await this.bus.execute<void, { code: string; message: string }>(
      new RecordLogin(
        this.metadata.create(),
        eventId,
        auth0UserId,
        email,
        emailVerified,
        connection,
        ip,
        userAgent,
        new Date(occurredAt),
      ),
    );
    if (result.isErr()) throw new UnprocessableEntityException(hookRefusal(result.error));
  }
}
