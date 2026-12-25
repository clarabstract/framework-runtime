Feature: changes.outdated-edit-refused

An edit never replaces somebody else's change that its caller hasn't
seen. An edit is an operation that names an existing record by its ID
and sends new values for that record's own properties, which are the
arguments the schema ties to them. It also says which version of the
record they were based on, in the argument expectedVersion. It is
required on every surface and of every caller, chats and scripts
included, and an edit without it is bad input. If the record has
changed since that version, the edit is refused as outdated and
changes nothing, and of two edits based on the same version at once,
only one goes through. A record's version is a whole number, 1 at
first, that goes up whenever anything stored in the record itself
changes, whoever changes it, and at no other time. The field version
gives it wherever a record that can be edited is read. An operation
that sends no new values for the record it names, such as a removal,
or that finds a record by something other than its ID, such as a
sign-in, takes no version. No edit goes unprotected unnoticed: a
service refuses to start if it has an edit of a record whose schema
gives no version or whose table doesn't count one, or if one of its
operations names a record and changes its properties, but the schema
leaves open which one record that is or what one of its arguments is
for.

Background:
Given a note Milk at version 3
And an operation that renames a note

Scenario Outline: an outdated edit on every surface
Given somebody renamed the note to Bread, which made it version 4
When a caller renames it to Eggs over <surface>, based on version 3
Then the call is refused as outdated
And the note is still Bread at version 4

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |

Scenario Outline: which version was named
When a caller renames the note to Eggs, based on <version>
Then <outcome>

Examples:
| version   | outcome                       |
| version 3 | the note is Eggs at version 4 |
| version 2 | it is refused as outdated     |
| version 9 | it is refused as outdated     |
| version 0 | it is refused as bad input    |

Scenario Outline: an edit that names no version
When a caller renames the note over <surface>, naming no version
Then the call is refused as bad input
And the note is still Milk

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |

Example: a new record
When a caller adds the note Eggs
Then the reply gives its version as 1

Example: where the version is read
When a caller renames the note to Eggs, based on version 3
Then the reply gives the note's version as 4
And so do the note read by its ID and the list of notes

Example: an edit that changes nothing
When a caller renames the note to Milk, based on version 3
Then the note is still at version 3

Example: a change to another record
When somebody adds a comment that belongs to the note
Then the note is still at version 3

Example: two at once
When two callers rename the note at the same moment
And both base it on version 3
Then one rename goes through and the other is refused as outdated
And the note is at version 4

Example: different values of one record
Given the note also has a colour, and an operation that changes it
When one caller renames the note, based on version 3
And another then changes its colour, based on version 3
Then the second is refused as outdated

Example: a change made by hand
Given somebody renamed the note to Bread straight in the database
When a caller renames it to Eggs, based on version 3
Then the call is refused as outdated

Example: removing takes no version
Given somebody renamed the note, which made it version 4
When a caller who last read version 3 removes the note
Then the note is removed

Example: an operation that resets a value takes no version
Given an operation that archives a note and clears its colour
And somebody renamed the note, which made it version 4
When a caller who last read version 3 archives the note
Then the note is archived and has no colour

Example: a record found by something else takes no version
Given a script's operation that finds a contact by email address
And updates the name that contact goes by
When the script runs it for a contact that others have changed
Then the contact has the new name

Example: a note that isn't there
When a caller renames a note that doesn't exist, based on version 1
Then the answer is that the note isn't found

Example: another household's note
When a caller in another household renames the note
And bases it on version 2
Then the answer is that the note isn't found

Example: a caller who may not rename
When a caller without a role that may rename notes does so
And bases it on version 2
Then the call is refused as not allowed

Scenario Outline: a service with an edit that would go unprotected
Given a service that can rename a note
And <gap>
When the service starts
Then it refuses to start, naming the operation and the note

Examples:
| gap                                                       |
| its schema gives a note no version                        |
| its notes table counts no versions, and keeps no history  |
| the operation takes the IDs of two notes                  |
| the operation takes a list of notes, each with a new name |
| nothing says that its argument title is the note's name   |

Example: an operation whose arguments are all accounted for
Given an operation that puts a note in a folder, both named by ID
And makes that the note's main folder if it has none
When the service starts
Then it starts, and the operation takes no version
