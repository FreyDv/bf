import { ActivateSpotService } from '../commands/activate/activate.service.js';
import { ActivateSpot } from '../commands/activate/activate.command.js';
import { ArchiveSpotService } from '../commands/archive/archive.service.js';
import { ArchiveSpot } from '../commands/archive/archive.command.js';
import { ConfirmSpotPrintedService } from '../commands/confirm-printed/confirm-printed.service.js';
import { ConfirmSpotPrinted } from '../commands/confirm-printed/confirm-printed.command.js';
import { CorrectSpotLocationService } from '../commands/correct-location/correct-location.service.js';
import { CorrectSpotLocation } from '../commands/correct-location/correct-location.command.js';
import { CreateSpotService } from '../commands/create-spot/create-spot.service.js';
import { CreateSpot } from '../commands/create-spot/create-spot.command.js';
import { DeactivateSpotService } from '../commands/deactivate/deactivate.service.js';
import { DeactivateSpot } from '../commands/deactivate/deactivate.command.js';
import { InstallSpotService } from '../commands/install/install.service.js';
import { InstallSpot } from '../commands/install/install.command.js';
import { ReactivateSpotService } from '../commands/reactivate/reactivate.service.js';
import { ReactivateSpot } from '../commands/reactivate/reactivate.command.js';
import { ReinstallSpotService } from '../commands/reinstall/reinstall.service.js';
import { ReinstallSpot } from '../commands/reinstall/reinstall.command.js';
import { RejectSpotActivationService } from '../commands/reject-activation/reject-activation.service.js';
import { RejectSpotActivation } from '../commands/reject-activation/reject-activation.command.js';
import { RemoveSpotService } from '../commands/remove/remove.service.js';
import { RemoveSpot } from '../commands/remove/remove.command.js';
import { SubmitSpotForActivationService } from '../commands/submit-for-activation/submit-for-activation.service.js';
import { SubmitSpotForActivation } from '../commands/submit-for-activation/submit-for-activation.command.js';
import { UpdateSpotContentService } from '../commands/update-content/update-content.service.js';
import { UpdateSpotContent } from '../commands/update-content/update-content.command.js';
import { WriteOffSpotService } from '../commands/write-off/write-off.service.js';
import { WriteOffSpot } from '../commands/write-off/write-off.command.js';
import type { SpotContentProps } from '../domain/value-objects/spot-content.value-object.js';
import type { SpotLocationProps } from '../domain/value-objects/spot-location.value-object.js';
import type { WriteOffReason } from '../domain/spot.types.js';
import { ADMIN, OWNER, inMemorySpotPorts } from './spot-ports.in-memory.js';

export const PLACE: SpotLocationProps = { latitude: 50.45, longitude: 30.52, address: null };

/**
 * The step definitions the use-case tests of every slice share (TST-4): each step runs its real handler through the
 * in-memory pipeline, as `actor`, and returns the handler's Result. `card(photo)` is a complete card with that photo.
 */
export function spotSteps(options: { adminId?: string | null } = {}) {
  const ports = inMemorySpotPorts(options);
  const { run, metadata, change, spots, clock, ids, photos } = ports;

  const create = new CreateSpotService(change, spots, clock, ids);
  const confirm = new ConfirmSpotPrintedService(change);
  const install = new InstallSpotService(change, ids);
  const reinstall = new ReinstallSpotService(change, ids);
  const update = new UpdateSpotContentService(change, photos);
  const correct = new CorrectSpotLocationService(change);
  const submit = new SubmitSpotForActivationService(change);
  const reject = new RejectSpotActivationService(change);
  const activate = new ActivateSpotService(change);
  const deactivate = new DeactivateSpotService(change);
  const reactivate = new ReactivateSpotService(change);
  const remove = new RemoveSpotService(change);
  const archive = new ArchiveSpotService(change);
  const writeOff = new WriteOffSpotService(change);

  const version = (spotId: string) => ports.spots.rows.get(spotId)?.version ?? 0;
  const openInstallation = (spotId: string) => {
    const installation = ports.spots.rows.get(spotId)?.installation;
    if (installation?.isOpen !== true) throw new Error(`spot ${spotId} has no open installation`);
    return installation.id;
  };

  const steps = {
    create: (actor: string, ownerId: string, requestId: string) =>
      run(create, new CreateSpot(metadata(actor), ownerId, requestId)),
    confirmPrinted: (actor: string, spotId: string, v = version(spotId)) =>
      run(confirm, new ConfirmSpotPrinted(metadata(actor), spotId, v)),
    install: (actor: string, spotId: string, location = PLACE, v = version(spotId)) =>
      run(install, new InstallSpot(metadata(actor), spotId, v, location)),
    reinstall: (actor: string, spotId: string, location = PLACE, v = version(spotId)) =>
      run(reinstall, new ReinstallSpot(metadata(actor), spotId, v, location)),
    updateContent: (
      actor: string,
      spotId: string,
      content: SpotContentProps,
      v = version(spotId),
    ) => run(update, new UpdateSpotContent(metadata(actor), spotId, v, content)),
    correctLocation: (
      actor: string,
      spotId: string,
      location: SpotLocationProps,
      v = version(spotId),
    ) => run(correct, new CorrectSpotLocation(metadata(actor), spotId, v, location)),
    submit: (actor: string, spotId: string, v = version(spotId)) =>
      run(submit, new SubmitSpotForActivation(metadata(actor), spotId, v)),
    reject: (actor: string, spotId: string, reason: string, v = version(spotId)) =>
      run(reject, new RejectSpotActivation(metadata(actor), spotId, v, reason)),
    activate: (actor: string, spotId: string, v = version(spotId)) =>
      run(activate, new ActivateSpot(metadata(actor), spotId, v)),
    deactivate: (actor: string, spotId: string, v = version(spotId)) =>
      run(deactivate, new DeactivateSpot(metadata(actor), spotId, v)),
    reactivate: (actor: string, spotId: string, v = version(spotId)) =>
      run(reactivate, new ReactivateSpot(metadata(actor), spotId, v)),
    remove: (actor: string, spotId: string, v = version(spotId)) =>
      run(remove, new RemoveSpot(metadata(actor), spotId, v)),
    archive: (actor: string, spotId: string, v = version(spotId)) =>
      run(archive, new ArchiveSpot(metadata(actor), spotId, v)),
    writeOff: (actor: string, spotId: string, reason: WriteOffReason, v = version(spotId)) =>
      run(writeOff, new WriteOffSpot(metadata(actor), spotId, v, reason)),
  };

  /** A complete card whose photo is uploaded under the open installation. */
  const card = (spotId: string, patch: Partial<SpotContentProps> = {}): SpotContentProps => {
    const photoId = ids.next();
    photos.put(openInstallation(spotId), photoId);
    return {
      name: null,
      description: 'У входа',
      findingInstructions: 'Слева',
      photoIds: [photoId],
      ...patch,
    };
  };

  const must = async (result: Promise<{ isOk(): boolean }>) => {
    if (!(await result).isOk()) throw new Error('a setup step was refused');
  };

  /** A plate of OWNER, issued by the administrator and brought to the named point of its life. */
  const plate = async (
    to: 'draft' | 'printed' | 'installed' | 'pending' | 'active' | 'inactive' | 'removed' = 'draft',
  ): Promise<string> => {
    const created = await steps.create(ADMIN, OWNER, ids.next());
    const spotId = created._unsafeUnwrap().spotId;
    const order = ['draft', 'printed', 'installed', 'pending', 'active', 'inactive'] as const;
    const reach = (point: (typeof order)[number]) =>
      to === 'removed'
        ? order.indexOf(point) <= order.indexOf('installed')
        : order.indexOf(point) <= order.indexOf(to);
    if (reach('printed')) await must(steps.confirmPrinted(ADMIN, spotId));
    if (reach('installed')) {
      await must(steps.install(OWNER, spotId));
      await must(steps.updateContent(OWNER, spotId, card(spotId)));
    }
    if (reach('pending')) await must(steps.submit(OWNER, spotId));
    if (reach('active')) await must(steps.activate(ADMIN, spotId));
    if (reach('inactive')) await must(steps.deactivate(OWNER, spotId));
    if (to === 'removed') await must(steps.remove(OWNER, spotId));
    return spotId;
  };

  return { ...ports, ...steps, card, plate, version, openInstallation };
}
