import { z } from 'zod';

/** Reject noncanonical identities; never silently rewrite a reference after hashing it. */
export const RuntimeIdentifierSchema = z.string().min(1).refine(value => value === value.trim(), {
  message: 'identifier_has_surrounding_whitespace',
});
