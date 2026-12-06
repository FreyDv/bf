export { GET } from '@bf/next-health';

// Dynamic, so that every probe runs the handler instead of reading a response prerendered at build time. A literal:
// `next build` reads segment config without running the file and refuses a re-exported one.
export const dynamic = 'force-dynamic';
