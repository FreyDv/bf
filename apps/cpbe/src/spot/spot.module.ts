import { Module } from '@nestjs/common';
import { CLOCK } from '@bf/command-bus';
import type { Clock } from '@bf/kernel';
import { SpotActors } from './application/spot-actors.js';
import { SpotChange } from './application/spot-change.js';
import { ActivateSpotProcedure } from './commands/activate/activate.procedure.js';
import { ActivateSpotService } from './commands/activate/activate.service.js';
import { ArchiveSpotProcedure } from './commands/archive/archive.procedure.js';
import { ArchiveSpotService } from './commands/archive/archive.service.js';
import { ConfirmSpotPrintedProcedure } from './commands/confirm-printed/confirm-printed.procedure.js';
import { ConfirmSpotPrintedService } from './commands/confirm-printed/confirm-printed.service.js';
import { CorrectSpotLocationProcedure } from './commands/correct-location/correct-location.procedure.js';
import { CorrectSpotLocationService } from './commands/correct-location/correct-location.service.js';
import { CreateSpotProcedure } from './commands/create-spot/create-spot.procedure.js';
import { CreateSpotService } from './commands/create-spot/create-spot.service.js';
import { DeactivateSpotProcedure } from './commands/deactivate/deactivate.procedure.js';
import { DeactivateSpotService } from './commands/deactivate/deactivate.service.js';
import { InstallSpotProcedure } from './commands/install/install.procedure.js';
import { InstallSpotService } from './commands/install/install.service.js';
import { ReactivateSpotProcedure } from './commands/reactivate/reactivate.procedure.js';
import { ReactivateSpotService } from './commands/reactivate/reactivate.service.js';
import { ReinstallSpotProcedure } from './commands/reinstall/reinstall.procedure.js';
import { ReinstallSpotService } from './commands/reinstall/reinstall.service.js';
import { RejectSpotActivationProcedure } from './commands/reject-activation/reject-activation.procedure.js';
import { RejectSpotActivationService } from './commands/reject-activation/reject-activation.service.js';
import { RemoveSpotProcedure } from './commands/remove/remove.procedure.js';
import { RemoveSpotService } from './commands/remove/remove.service.js';
import { SubmitSpotForActivationProcedure } from './commands/submit-for-activation/submit-for-activation.procedure.js';
import { SubmitSpotForActivationService } from './commands/submit-for-activation/submit-for-activation.service.js';
import { UpdateSpotContentProcedure } from './commands/update-content/update-content.procedure.js';
import { UpdateSpotContentService } from './commands/update-content/update-content.service.js';
import { WriteOffSpotProcedure } from './commands/write-off/write-off.procedure.js';
import { WriteOffSpotService } from './commands/write-off/write-off.service.js';
import { GenerateSpotQrProcedure } from './queries/generate-qr/generate-qr.procedure.js';
import { GenerateSpotQrQueryHandler } from './queries/generate-qr/generate-qr.query-handler.js';
import { GetSpotProcedure } from './queries/get-spot/get-spot.procedure.js';
import { GetSpotQueryHandler } from './queries/get-spot/get-spot.query-handler.js';
import { RequestSpotPhotoUploadProcedure } from './queries/request-photo-upload/request-photo-upload.procedure.js';
import { RequestSpotPhotoUploadQueryHandler } from './queries/request-photo-upload/request-photo-upload.query-handler.js';
import { SearchSpotsProcedure } from './queries/search-spots/search-spots.procedure.js';
import { SearchSpotsQueryHandler } from './queries/search-spots/search-spots.query-handler.js';
import { ViewSpotProcedure } from './queries/view-spot/view-spot.procedure.js';
import { ViewSpotQueryHandler } from './queries/view-spot/view-spot.query-handler.js';
import { DrizzleSpotRead } from './infrastructure/spot-read.adapter.js';
import { DrizzleSpotRepository } from './infrastructure/spot.repository.js';
import {
  DisabledSpotPhotos,
  SpacesSpotPhotos,
  spotPhotosConfig,
} from './infrastructure/spot-photos.adapter.js';
import { QrSpotQrRenderer } from './infrastructure/spot-qr.adapter.js';
import { SpotRouter } from './spot.router.js';
import { SPOT_ADMIN_ID, SPOT_PHOTOS, SPOT_QR, SPOT_READ, SPOT_REPOSITORY } from './spot.tokens.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads SPOT_ADMIN_CUSTOMER_ID once, at startup (Trust boundaries): unset is "no administrator", a value that is not a
 * UUID stops cpbe, so a typo never silently leaves the plates without one.
 */
export function spotAdminId(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = env['SPOT_ADMIN_CUSTOMER_ID']?.trim() ?? '';
  if (value === '') return null;
  if (!UUID.test(value)) throw new Error('SPOT_ADMIN_CUSTOMER_ID must be a customer UUID');
  return value.toLowerCase();
}

// The QR plates of checkpoints (specs/spot-lifecycle): one tRPC router for the module (QRY-9), the slices, and the
// adapters bound to the ports (DEP-4). Photos run only with the SPOT_PHOTOS_* keys; without them a card without
// photos still works (ADR-033 item 11).
@Module({
  providers: [
    SpotRouter,
    SpotActors,
    SpotChange,
    ActivateSpotProcedure,
    ActivateSpotService,
    ArchiveSpotProcedure,
    ArchiveSpotService,
    ConfirmSpotPrintedProcedure,
    ConfirmSpotPrintedService,
    CorrectSpotLocationProcedure,
    CorrectSpotLocationService,
    CreateSpotProcedure,
    CreateSpotService,
    DeactivateSpotProcedure,
    DeactivateSpotService,
    InstallSpotProcedure,
    InstallSpotService,
    ReactivateSpotProcedure,
    ReactivateSpotService,
    ReinstallSpotProcedure,
    ReinstallSpotService,
    RejectSpotActivationProcedure,
    RejectSpotActivationService,
    RemoveSpotProcedure,
    RemoveSpotService,
    SubmitSpotForActivationProcedure,
    SubmitSpotForActivationService,
    UpdateSpotContentProcedure,
    UpdateSpotContentService,
    WriteOffSpotProcedure,
    WriteOffSpotService,
    GenerateSpotQrProcedure,
    GenerateSpotQrQueryHandler,
    GetSpotProcedure,
    GetSpotQueryHandler,
    RequestSpotPhotoUploadProcedure,
    RequestSpotPhotoUploadQueryHandler,
    SearchSpotsProcedure,
    SearchSpotsQueryHandler,
    ViewSpotProcedure,
    ViewSpotQueryHandler,
    { provide: SPOT_REPOSITORY, useClass: DrizzleSpotRepository },
    { provide: SPOT_READ, useClass: DrizzleSpotRead },
    { provide: SPOT_QR, useClass: QrSpotQrRenderer },
    {
      provide: SPOT_PHOTOS,
      inject: [CLOCK],
      useFactory: (clock: Clock) => {
        const config = spotPhotosConfig();
        return config === null ? new DisabledSpotPhotos() : new SpacesSpotPhotos(config, clock);
      },
    },
    { provide: SPOT_ADMIN_ID, useFactory: () => spotAdminId() },
  ],
})
export class SpotModule {}
