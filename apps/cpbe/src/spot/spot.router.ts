import { TRPCError } from '@trpc/server';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { Result } from '@bf/kernel';
import { CreateSpotProcedure } from './commands/create-spot/create-spot.procedure.js';
import { CreateSpotRequest } from './commands/create-spot/create-spot.request.dto.js';
import { ConfirmSpotPrintedProcedure } from './commands/confirm-printed/confirm-printed.procedure.js';
import { ConfirmSpotPrintedRequest } from './commands/confirm-printed/confirm-printed.request.dto.js';
import { InstallSpotProcedure } from './commands/install/install.procedure.js';
import { InstallSpotRequest } from './commands/install/install.request.dto.js';
import { ReinstallSpotProcedure } from './commands/reinstall/reinstall.procedure.js';
import { ReinstallSpotRequest } from './commands/reinstall/reinstall.request.dto.js';
import { UpdateSpotContentProcedure } from './commands/update-content/update-content.procedure.js';
import { UpdateSpotContentRequest } from './commands/update-content/update-content.request.dto.js';
import { CorrectSpotLocationProcedure } from './commands/correct-location/correct-location.procedure.js';
import { CorrectSpotLocationRequest } from './commands/correct-location/correct-location.request.dto.js';
import { SubmitSpotForActivationProcedure } from './commands/submit-for-activation/submit-for-activation.procedure.js';
import { SubmitSpotForActivationRequest } from './commands/submit-for-activation/submit-for-activation.request.dto.js';
import { RejectSpotActivationProcedure } from './commands/reject-activation/reject-activation.procedure.js';
import { RejectSpotActivationRequest } from './commands/reject-activation/reject-activation.request.dto.js';
import { ActivateSpotProcedure } from './commands/activate/activate.procedure.js';
import { ActivateSpotRequest } from './commands/activate/activate.request.dto.js';
import { DeactivateSpotProcedure } from './commands/deactivate/deactivate.procedure.js';
import { DeactivateSpotRequest } from './commands/deactivate/deactivate.request.dto.js';
import { ReactivateSpotProcedure } from './commands/reactivate/reactivate.procedure.js';
import { ReactivateSpotRequest } from './commands/reactivate/reactivate.request.dto.js';
import { RemoveSpotProcedure } from './commands/remove/remove.procedure.js';
import { RemoveSpotRequest } from './commands/remove/remove.request.dto.js';
import { ArchiveSpotProcedure } from './commands/archive/archive.procedure.js';
import { ArchiveSpotRequest } from './commands/archive/archive.request.dto.js';
import { WriteOffSpotProcedure } from './commands/write-off/write-off.procedure.js';
import { WriteOffSpotRequest } from './commands/write-off/write-off.request.dto.js';
import { GetSpotProcedure } from './queries/get-spot/get-spot.procedure.js';
import { GetSpotRequest } from './queries/get-spot/get-spot.request.dto.js';
import { SearchSpotsProcedure } from './queries/search-spots/search-spots.procedure.js';
import { SearchSpotsRequest } from './queries/search-spots/search-spots.request.dto.js';
import { GenerateSpotQrProcedure } from './queries/generate-qr/generate-qr.procedure.js';
import { GenerateSpotQrRequest } from './queries/generate-qr/generate-qr.request.dto.js';
import { ViewSpotProcedure } from './queries/view-spot/view-spot.procedure.js';
import { ViewSpotRequest } from './queries/view-spot/view-spot.request.dto.js';
import { RequestSpotPhotoUploadProcedure } from './queries/request-photo-upload/request-photo-upload.procedure.js';
import { RequestSpotPhotoUploadRequest } from './queries/request-photo-upload/request-photo-upload.request.dto.js';
import { SpotDetailsResponse, SpotViewResponse } from './dtos/spot-details.response.dto.js';
import { SpotPhotoUploadResponse, SpotQrResponse } from './dtos/spot-media.response.dto.js';
import { SpotSearchResponse } from './dtos/spot-search.response.dto.js';
import { SpotCreatedResponse, SpotVersionResponse } from './dtos/spot-version.response.dto.js';

/** What the tRPC context of cpbe carries (ADR-031 item 31): the verified customer, null for a guest. */
interface SpotTrpcContext {
  readonly actorId: string | null;
}

// ERR-4: each refusal of the module to its transport meaning; an unknown code is a fault and stays a 500.
const TRANSPORT: Readonly<Record<string, TRPCError['code']>> = {
  'SPOT.NOT_FOUND': 'NOT_FOUND',
  'SPOT.FORBIDDEN': 'FORBIDDEN',
  'SPOT.VERSION_CONFLICT': 'CONFLICT',
  'SPOT.REQUEST_CONFLICT': 'CONFLICT',
  'SPOT.INVALID_TRANSITION': 'PRECONDITION_FAILED',
  'SPOT.INCOMPLETE_CONTENT': 'PRECONDITION_FAILED',
  'SPOT.INVALID_LOCATION': 'BAD_REQUEST',
  'SPOT.INVALID_MEDIA': 'BAD_REQUEST',
  'SPOT.INVALID_REASON': 'BAD_REQUEST',
};

/** Every procedure of `spot` needs a signed-in customer; a guest gets nothing from the module (Trust boundaries). */
function actorOf(ctx: SpotTrpcContext): string {
  if (ctx.actorId === null) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Нужен вход' });
  return ctx.actorId;
}

async function answer<T>(
  pending: Promise<Result<T, { code: string; message: string }>>,
): Promise<T> {
  const result = await pending;
  if (result.isOk()) return result.value;
  const code = TRANSPORT[result.error.code];
  if (code === undefined) throw new Error(`spot: no transport mapping for ${result.error.code}`);
  throw new TRPCError({ code, message: result.error.message });
}

/**
 * The one tRPC router of the module (QRY-9): `nestjs-trpc` keeps one router per alias, so every procedure of `spot`
 * is declared here and runs in its slice's `.procedure.ts`. A method only declares the procedure, requires a
 * signed-in actor and maps a refusal to its tRPC code (ERR-4).
 */
@Router({ alias: 'spot' })
export class SpotRouter {
  constructor(
    private readonly createProcedure: CreateSpotProcedure,
    private readonly confirmPrintedProcedure: ConfirmSpotPrintedProcedure,
    private readonly installProcedure: InstallSpotProcedure,
    private readonly reinstallProcedure: ReinstallSpotProcedure,
    private readonly updateContentProcedure: UpdateSpotContentProcedure,
    private readonly correctLocationProcedure: CorrectSpotLocationProcedure,
    private readonly submitForActivationProcedure: SubmitSpotForActivationProcedure,
    private readonly rejectActivationProcedure: RejectSpotActivationProcedure,
    private readonly activateProcedure: ActivateSpotProcedure,
    private readonly deactivateProcedure: DeactivateSpotProcedure,
    private readonly reactivateProcedure: ReactivateSpotProcedure,
    private readonly removeProcedure: RemoveSpotProcedure,
    private readonly archiveProcedure: ArchiveSpotProcedure,
    private readonly writeOffProcedure: WriteOffSpotProcedure,
    private readonly getProcedure: GetSpotProcedure,
    private readonly searchProcedure: SearchSpotsProcedure,
    private readonly generateQrProcedure: GenerateSpotQrProcedure,
    private readonly viewProcedure: ViewSpotProcedure,
    private readonly photoUploadProcedure: RequestSpotPhotoUploadProcedure,
  ) {}

  @Mutation({ input: CreateSpotRequest, output: SpotCreatedResponse })
  create(@Ctx() ctx: SpotTrpcContext, @Input() input: CreateSpotRequest) {
    return answer(this.createProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: ConfirmSpotPrintedRequest, output: SpotVersionResponse })
  confirmPrinted(@Ctx() ctx: SpotTrpcContext, @Input() input: ConfirmSpotPrintedRequest) {
    return answer(this.confirmPrintedProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: InstallSpotRequest, output: SpotVersionResponse })
  install(@Ctx() ctx: SpotTrpcContext, @Input() input: InstallSpotRequest) {
    return answer(this.installProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: ReinstallSpotRequest, output: SpotVersionResponse })
  reinstall(@Ctx() ctx: SpotTrpcContext, @Input() input: ReinstallSpotRequest) {
    return answer(this.reinstallProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: UpdateSpotContentRequest, output: SpotVersionResponse })
  updateContent(@Ctx() ctx: SpotTrpcContext, @Input() input: UpdateSpotContentRequest) {
    return answer(this.updateContentProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: CorrectSpotLocationRequest, output: SpotVersionResponse })
  correctLocation(@Ctx() ctx: SpotTrpcContext, @Input() input: CorrectSpotLocationRequest) {
    return answer(this.correctLocationProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: SubmitSpotForActivationRequest, output: SpotVersionResponse })
  submitForActivation(@Ctx() ctx: SpotTrpcContext, @Input() input: SubmitSpotForActivationRequest) {
    return answer(this.submitForActivationProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: RejectSpotActivationRequest, output: SpotVersionResponse })
  rejectActivation(@Ctx() ctx: SpotTrpcContext, @Input() input: RejectSpotActivationRequest) {
    return answer(this.rejectActivationProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: ActivateSpotRequest, output: SpotVersionResponse })
  activate(@Ctx() ctx: SpotTrpcContext, @Input() input: ActivateSpotRequest) {
    return answer(this.activateProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: DeactivateSpotRequest, output: SpotVersionResponse })
  deactivate(@Ctx() ctx: SpotTrpcContext, @Input() input: DeactivateSpotRequest) {
    return answer(this.deactivateProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: ReactivateSpotRequest, output: SpotVersionResponse })
  reactivate(@Ctx() ctx: SpotTrpcContext, @Input() input: ReactivateSpotRequest) {
    return answer(this.reactivateProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: RemoveSpotRequest, output: SpotVersionResponse })
  remove(@Ctx() ctx: SpotTrpcContext, @Input() input: RemoveSpotRequest) {
    return answer(this.removeProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: ArchiveSpotRequest, output: SpotVersionResponse })
  archive(@Ctx() ctx: SpotTrpcContext, @Input() input: ArchiveSpotRequest) {
    return answer(this.archiveProcedure.run(actorOf(ctx), input));
  }

  @Mutation({ input: WriteOffSpotRequest, output: SpotVersionResponse })
  writeOff(@Ctx() ctx: SpotTrpcContext, @Input() input: WriteOffSpotRequest) {
    return answer(this.writeOffProcedure.run(actorOf(ctx), input));
  }

  @Query({ input: GetSpotRequest, output: SpotDetailsResponse })
  get(@Ctx() ctx: SpotTrpcContext, @Input() input: GetSpotRequest) {
    return answer(this.getProcedure.run(actorOf(ctx), input));
  }

  @Query({ input: SearchSpotsRequest, output: SpotSearchResponse })
  search(@Ctx() ctx: SpotTrpcContext, @Input() input: SearchSpotsRequest) {
    return this.searchProcedure.run(actorOf(ctx), input);
  }

  @Query({ input: GenerateSpotQrRequest, output: SpotQrResponse })
  generateQr(@Ctx() ctx: SpotTrpcContext, @Input() input: GenerateSpotQrRequest) {
    return answer(this.generateQrProcedure.run(actorOf(ctx), input));
  }

  @Query({ input: ViewSpotRequest, output: SpotViewResponse })
  view(@Ctx() ctx: SpotTrpcContext, @Input() input: ViewSpotRequest) {
    actorOf(ctx);
    return this.viewProcedure.run(input);
  }

  @Query({ input: RequestSpotPhotoUploadRequest, output: SpotPhotoUploadResponse })
  photoUpload(@Ctx() ctx: SpotTrpcContext, @Input() input: RequestSpotPhotoUploadRequest) {
    return answer(this.photoUploadProcedure.run(actorOf(ctx), input));
  }
}
