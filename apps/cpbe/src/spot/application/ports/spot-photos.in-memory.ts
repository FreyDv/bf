import type { SpotPhotoUpload, SpotPhotos } from './spot-photos.port.js';

/** The in-memory double of SpotPhotos (TST-5): a set of uploaded keys `{installationId}/{photoId}`. */
export class InMemorySpotPhotos implements SpotPhotos {
  readonly uploaded = new Set<string>();
  readonly uploads: SpotPhotoUpload[] = [];

  /** Puts a file in place, as the browser would after `uploadUrl`. */
  put(installationId: string, photoId: string): void {
    this.uploaded.add(`${installationId}/${photoId}`);
  }

  areUploaded(installationId: string, photoIds: readonly string[]): Promise<boolean> {
    return Promise.resolve(photoIds.every((id) => this.uploaded.has(`${installationId}/${id}`)));
  }

  uploadUrl(upload: SpotPhotoUpload): Promise<string> {
    this.uploads.push(upload);
    return Promise.resolve(`memory://upload/${upload.installationId}/${upload.photoId}`);
  }

  viewUrls(installationId: string, photoIds: readonly string[]): Promise<string[]> {
    return Promise.resolve(
      photoIds
        .filter((id) => this.uploaded.has(`${installationId}/${id}`))
        .map((id) => `memory://view/${installationId}/${id}`),
    );
  }
}
