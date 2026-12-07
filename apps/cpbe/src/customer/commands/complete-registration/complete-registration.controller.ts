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
import { CompleteRegistration } from './complete-registration.command.js';
import { CompleteRegistrationRequest } from './complete-registration.request.dto.js';

/** POST /api/auth0/registration, called by the Auth0 Action `cp-registration` (specs/customer-access). */
@Controller('auth0')
@UseGuards(Auth0HookGuard)
@UseFilters(Auth0HookExceptionFilter)
export class CompleteRegistrationController {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  @Post('registration')
  @HttpCode(204)
  async completeRegistration(@Body() body: unknown): Promise<void> {
    const request = CompleteRegistrationRequest.safeParse(body);
    if (!request.success) throw new BadRequestException(hookValidation(request.error.issues));

    const { eventId, auth0UserId, email, connection, occurredAt } = request.data;
    const result = await this.bus.execute<void, { code: string; message: string }>(
      new CompleteRegistration(
        this.metadata.create(),
        eventId,
        auth0UserId,
        email,
        connection,
        new Date(occurredAt),
      ),
    );
    if (result.isErr()) throw new UnprocessableEntityException(hookRefusal(result.error));
  }
}
