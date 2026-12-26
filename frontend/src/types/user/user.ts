export interface UserRead {
  id: string;
  username: string;
  /** IANA name, such as `Asia/Kolkata`. All times of day are local to it. */
  timezone: string;
}

export type UserUpdate = Partial<Pick<UserRead, "timezone">>;
