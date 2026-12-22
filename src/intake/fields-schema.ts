/**
 * The output the local model returns when it reads your comment on the fields Claude may see (ticket 19): the fields it turns on and
 * off, by the names of the list it was given. The gateway checks the reply against this schema; code checks each name (fields-set.ts).
 */
import { arr, obj, str } from "@earendil-works/pi-schema";

export const FIELDS_READING = obj({
	on: arr(str()),
	off: arr(str()),
});
