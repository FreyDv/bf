/** What the browser asks to upload, already checked by the request DTO (JPEG, PNG or WebP, at most 10 MB). */
export interface SpotPhotoUpload {
  readonly installationId: string;
  readonly photoId: string;
  readonly contentType: string;
  readonly size: number;
}

/**
 * The photo files of the installations (ADR-033 items 10, 15): a file belongs to one installation by its key, so a photo
 * of another plate or of an earlier installation cannot be referenced (Interface contracts). Unavailable storage throws
 * (ERR-3); a missing file is an answer.
 */
export interface SpotPhotos {
  /** Every photo is uploaded under this installation with an allowed type and size. */
  areUploaded(installationId: string, photoIds: readonly string[]): Promise<boolean>;
  /** A short-lived link the browser uploads one file with, straight to storage. */
  uploadUrl(upload: SpotPhotoUpload): Promise<string>;
  /** Links valid for 10 minutes, in the card's order; a file that is gone is left out (G12). */
  viewUrls(installationId: string, photoIds: readonly string[]): Promise<string[]>;
}
