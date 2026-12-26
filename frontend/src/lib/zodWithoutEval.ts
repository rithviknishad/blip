import { config } from "zod";

/**
 * Zod writes faster parsers with `new Function`, and tries once whether it may.
 * The security policy of the page refuses that and reports the try. This file
 * must be the first import of the app: a schema asks when it is made.
 */
config({ jitless: true });
