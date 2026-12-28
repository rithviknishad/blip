/**
 * The unit tests, here and in `mcp/`, begin on the Sunday before the sample world's
 * Monday, whatever the calendar says. The clock goes on from there, so measuring a time
 * still works. Without this, what the sample world has done is too long ago one day.
 */
const SUNDAY = Date.parse("2026-12-27T06:30:00Z");

const RealDate = Date;
const ahead = SUNDAY - RealDate.now();

globalThis.Date = class extends RealDate {
  constructor(...given: [] | [number | string | Date]) {
    if (given.length === 0) super(RealDate.now() + ahead);
    // All forms of the constructor, such as year and month.
    else super(...given);
  }
  static override now() {
    return RealDate.now() + ahead;
  }
} as DateConstructor;
