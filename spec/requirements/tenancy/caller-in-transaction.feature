Feature: tenancy.caller-in-transaction

Inside every operation's transaction, the database can read the
caller's tenant, user and roles, so a policy finer than the tenant
can be added to a table without changing any handler. None of it
carries over to the next transaction on the same connection, and
neither does anything an operation makes there: one that leaves a
temporary table or an open cursor behind, or a changed database
role, is refused, and nothing it wrote remains.

Example: a policy on the caller's user
Given a notes policy that shows each note only to its writer
And users U1 and U2 in household A each wrote one note
When U1 lists notes
Then U1 gets only their own note

Example: a policy on the caller's role
Given a notes policy that shows every note to the EDITOR role
When a caller holding READER and EDITOR lists notes
Then they get every note in their household

Example: nothing leaks between requests
Given the service holds a single database connection
When U1 lists notes and then U2 lists notes
Then U2's transaction sees U2 as the user, never U1

Rule:
Background:
Given the service holds a single database connection

Example: a temporary table doesn't reach the next caller
When a handler for household A copies A's notes to a temporary table
Then the call fails as an internal error
And a handler for household B finds no such table

Example: a held cursor doesn't reach the next caller
When a handler for household A leaves a cursor open past its commit
Then the call fails as an internal error
And a handler for household B can't fetch from that cursor

Example: a changed database role doesn't reach the next caller
When a handler for household A switches to another database role
Then the call fails as an internal error
And household B's next operation runs as the service's login
