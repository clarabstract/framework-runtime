Feature: transactions.reads-cannot-write

An operation the schema declares as a query runs where it can't
change anything: any write it attempts fails, and nothing changes.

Example: a query that tries to write
Given a query whose handler inserts a note
When a caller runs the query
Then the call fails as an internal error
And no note was added

Example: a mutation can still write
Given a mutation whose handler inserts a note
When a caller runs the mutation
Then the note exists afterwards
