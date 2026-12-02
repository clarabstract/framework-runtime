Feature: idempotency.retry-returns-first-result

Every mutation the schema doesn't declare idempotent takes an
optional idempotency key, on every surface. A repeat of a keyed call
by the same user in the same tenant, with the same key and the same
arguments, is checked like any other call and then runs nothing
and returns the first call's result. The same key with other
arguments, or on another operation, is refused as bad input. Only a
call that committed is remembered, so one that ended in an error
runs again. Two calls with the same key at once run the operation
once, and both get its result. What is remembered is walled off by
tenant like any other tenant data.

Background:
Given a mutation addNote that isn't declared idempotent

Scenario Outline: a retry on every surface
When a caller adds the note Milk with key k1 over <surface>
And sends the same call again with key k1 over <surface>
Then both replies hold the same note
And there is one note Milk

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |

Example: no key, no memory
When a caller adds the note Milk twice with no key
Then there are two notes Milk

Example: the same key with other arguments
When a caller adds Milk with key k1, then Eggs with key k1
Then the second call is refused as bad input
And there is no note Eggs

Example: the same key on another operation
Given a mutation addTag that isn't declared idempotent
When a caller adds the note Milk with key k1
And then adds the tag urgent with key k1
Then the second call is refused as bad input

Example: a call that failed is not remembered
Given addNote ends in a declared error the first time only
When a caller adds Milk with key k1 and gets the error
And sends the same call again with key k1
Then the note Milk is added

Example: another user's key is their own
When user U1 in household A adds the note Milk with key k1
And user U2 in household A adds the note Milk with key k1
Then each of them has their own note Milk

Example: the same user's key in another tenant
When user U1 in household A adds the note Milk with key k1
And user U1, acting in household B, adds the note Milk with key k1
Then each household has its own note Milk

Example: a replay without the write scope
Given a caller added the note Milk with key k1
When the caller sends the same call with key k1
And a token granting only the read scope
Then the call is refused as not allowed

Example: a replay after losing the role
Given a caller added the note Milk with key k1
When the caller sends the same call with key k1
And a token that no longer lists the role
Then the call is refused as not allowed

Example: remembered results stay inside the tenant
Given user U1 in household A added the note Milk with key k1
When a handler for household B reads every remembered result
Then it gets none

Example: two at once
When two calls add Milk with key k1 at the same moment
Then there is one note Milk
And both replies hold the same note

Scenario Outline: which operations take a key
Given an operation that is <effect>
When a caller calls it with an idempotency key
Then the call <outcome>

Examples:
| effect              | outcome                 |
| a write             | runs                    |
| destructive         | runs                    |
| an idempotent write | is refused as bad input |
| a query             | is refused as bad input |
