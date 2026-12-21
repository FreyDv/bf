/** The read side other modules' callers need from customers: who an Auth0 account is (APP-10, read without locks). */
export interface CustomerDirectory {
  /** The id of the active customer of this Auth0 account, or null; a pending customer has not signed in yet. */
  activeIdOf(auth0UserId: string): Promise<string | null>;
}
