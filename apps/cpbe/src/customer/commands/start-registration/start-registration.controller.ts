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
import { StartRegistration } from './start-registration.command.js';
import { StartRegistrationRequest } from './start-registration.request.dto.js';

/** POST /api/auth0/pre-registration, called by the Auth0 Action `cp-pre-registration` (specs/customer-access). */
@Controller('auth0')
@UseGuards(Auth0HookGuard)
@UseFilters(Auth0HookExceptionFilter)
export class StartRegistrationController {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  @Post('pre-registration')
  @HttpCode(204)
  async startRegistration(@Body() body: unknown): Promise<void> {
    const request = StartRegistrationRequest.safeParse(body);
    if (!request.success) throw new BadRequestException(hookValidation(request.error.issues));

    const result = await this.bus.execute<void, { code: string; message: string }>(
      new StartRegistration(this.metadata.create(), request.data.email),
    );
    if (result.isErr()) throw new UnprocessableEntityException(hookRefusal(result.error));
  }
}
