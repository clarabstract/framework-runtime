Feature: transactions.all-or-nothing

Everything one operation writes commits together. If the operation
returns a declared error or fails in any other way, none of its
writes remain. A handler leaves the transaction to the framework:
an operation whose SQL commits or rolls back by itself is refused,
and nothing it writes after that point is kept.

Background:
Given an operation that writes a note and then a tag

Example: success keeps both
When it succeeds
Then the next operation sees the note and the tag

Example: a declared error keeps neither
When it returns a declared error after writing both
Then neither the note nor the tag exists

Example: a failure keeps neither
When the tag write fails after the note was written
Then the note does not exist either

Example: a handler that commits by itself
Given the operation's SQL commits after writing the note
When it then writes the tag
Then the call fails as an internal error
And the tag does not exist
