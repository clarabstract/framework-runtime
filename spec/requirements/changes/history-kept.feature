Feature: changes.history-kept

What a record held before a change isn't lost. Each time something a
record itself holds changes, its history keeps what it then held, when
that was and which operation did it, and so who ran that. A change
made straight in the database is there too, with no operation beside
it. A removed record keeps what it last held. The history covers every
property that the record itself stores and the entity's spec doesn't
leave out, and nothing else its table holds, such as the hash of a
code. A change to nothing it covers adds nothing. A service with a
table that keeps more or less than the spec asks for refuses to start.
For a record older than its history, the history begins with what the
record held just before its first change or its removal. Whatever is
kept can be read back exactly as it was, and what can't is reported,
never given wrong. The history is walled off by tenant like any other
tenant data, and the service itself can add to it but never change or
remove what is there, so a handler's mistake can't rewrite it. Whoever
owns the database is trusted.

Example: every version, and who made it
Given U1 added the note Milk
When U2 renames it to Eggs
Then its history holds Milk, added by U1, and then Eggs, by U2
And each with the time it was made

Example: a removed record
Given U1 added the note Milk
When U2 removes it
Then its history still holds Milk, and that U2 removed it

Example: a change made by hand
Given the note Milk
When somebody renames it to Eggs straight in the database
Then its history holds Eggs, with no operation beside it

Example: a change that failed
Given the note Milk
When renaming it to Eggs ends in an error
Then its history holds no Eggs

Example: a record older than its history
Given the note Milk was there before notes had a history
When U1 renames it to Eggs
Then its history holds Milk, with no operation beside it
And then Eggs, by U1

Example: an older record that is removed
Given the note Milk was there before notes had a history
When U1 removes it
Then its history holds Milk, and that U1 removed it

Example: a value that was cleared
Given a note with the colour red
When U1 clears its colour
Then its history holds the note with red, and then with no colour

Scenario Outline: reading back old versions of a long text
Given a note whose text is 10,000 characters long
And <edits>
When each version of it is read back
Then each is the text exactly as it was then

Examples:
| edits                                            |
| 250 small edits, one after another               |
| edits at the start, middle and end in one change |
| the text replaced whole, then put back           |
| an edit that adds emoji and accented letters     |

Example: a table that gained a column
Given a note with a history of three versions
When a migration gives notes a colour
And the note is renamed
Then each of the four versions is read back as it was

Example: a version that can't be read back
Given a kept version of a note was damaged in the database
When that version is read back
Then it is reported as damaged, and no text is given for it

Example: a property left out
Given the spec of notes leaves the note's text out of the history
When U1 changes only the text of the note Milk
Then its history has nothing new, and its text is nowhere in it
And the note's version has still gone up

Example: a column the spec doesn't describe
Given the invites table holds the hash of each invite's code
And the spec of invites doesn't mention the hash
When an invite is withdrawn
Then its history holds the invite, and the hash is nowhere in it

Scenario Outline: a table that doesn't keep what the spec asks for
Given a service whose spec <asks>
And whose notes table <does>
When the service starts
Then it refuses to start, naming notes

Examples:
| asks                        | does                               |
| asks for a history of notes | keeps no history                   |
| asks for a history of notes | keeps one without the text         |
| asks for a history of notes | keeps one that was switched off    |
| asks for a history of notes | keeps one with an undescribed hash |
| leaves out the note's text  | keeps one with the text            |
| switches off notes' history | keeps one                          |

Example: a table that differs from the spec only in form
Given the spec of notes has a property that is worked out, not stored
And another that the notes table keeps under a different name
And the table's history keeps every property it stores
When the service starts
Then it starts

Example: a spec that asks for none
Given a service whose spec switches off the history of notes
And whose notes table doesn't keep one
When the service starts
Then it starts

Scenario Outline: a handler that touches the history
Given the history of the note Milk
When a handler tries to <act> what the history holds
Then its operation fails
And the history is as it was

Examples:
| act    |
| change |
| remove |

Example: another household
Given a note in household A with a history
When a handler for household B reads every note's history
Then it gets nothing of household A's
