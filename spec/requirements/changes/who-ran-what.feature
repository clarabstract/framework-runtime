Feature: changes.who-ran-what

For every change made through a service, its owner can find out later
who made it. Each mutation that succeeds leaves a record of the
caller, by user ID, tenant and roles, of the operation and the time,
and of the records it was given or gave back, by their IDs. It is kept
together with the change, so neither is ever there without the other.
Nothing else the caller sent is in it, because that can be an invite
code or somebody's address. A query, a call that was refused or
failed, and a repeat answered from its idempotency key leave none. The
service's author writes nothing for this. The record is walled off by
tenant like any other tenant data, and the service itself can add to
it but never change or remove what is there, so a handler's mistake
can't rewrite it. Whoever owns the database is trusted.

Scenario Outline: a change on every surface
Given user U1 acts in household A with the role CHAT
When U1 adds a note over <surface>
Then the record says that U1 ran addNote in household A as CHAT
And it says when, and gives the new note's ID

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |

Scenario Outline: which note was changed or removed
Given a note Milk
When a caller <change> it
Then the record gives that note's ID

Examples:
| change  |
| renames |
| removes |

Example: an operation given several records
Given an operation that lets a person use a service
When the owner runs it for person P and service S
Then the record gives P's ID and S's ID, each by its argument's name

Example: what was sent stays out
When the owner adds a person by the address ann@example.org
Then nothing in the record holds ann@example.org

Scenario Outline: calls that leave no record
When a caller <call>
Then the record has nothing new

Examples:
| call                                    |
| lists the notes                         |
| adds a note without the role it takes   |
| adds a note and gets a declared error   |
| adds a note and the handler fails       |
| renames a note from an outdated version |
| repeats a call with its idempotency key |

Example: a change that changed nothing
Given a note Milk
When a caller renames it to Milk
Then the record says who ran the rename

Example: no change without its record
Given the record can't be written
When a caller adds the note Eggs
Then the call fails
And there is no note Eggs

Scenario Outline: a handler that touches the record
Given the record says that U1 added the note Milk
When a handler tries to <act> what the record holds
Then its operation fails
And the record still says that U1 added the note Milk

Examples:
| act    |
| change |
| remove |

Example: another household
Given the record says that U1 changed a note in household A
When a handler for household B reads the whole record
Then it gets nothing of household A's
