// What a test service's handlers report, in the forms graphql-command-runner takes.
import { BadInputError } from 'service-surfaces-host';

/** A declared error, for a payload's `errors`. */
export const declaredError = (typename: string, fields: Record<string, unknown>): Record<string, unknown> => ({ __typename: typename, ...fields });

/** What a handler throws to refuse its arguments. */
export const badInput = (message: string): BadInputError => new BadInputError(message);
