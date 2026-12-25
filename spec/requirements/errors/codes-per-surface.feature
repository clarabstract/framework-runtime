Feature: errors.codes-per-surface

Each outcome of a call comes out with the code one table gives for its
surface, and a declared error also carries its type name and its
fields in the body on every surface. A caller branches on the type
name, which is the same everywhere; the code is only coarse. Over
GraphQL a declared error, NotFound included, has no code at all, only
its type name in the payload's errors. An unexpected failure has a row
in the table like any other outcome, and so has an edit refused as
outdated, which tells the caller to read the record again. That one
has no type name, and no other outcome without one has its code; over
MCP its message tells. A handler can refuse its arguments as bad
input, which comes out with the bad-input code and keeps nothing it
wrote. A request a surface can't take at all, by its method, its media
type or what the caller will accept back, is bad input too, sent with
the HTTP status that names the reason. Over MCP, bad input and not
allowed are tool errors when they answer a tool call. When the caller,
or the tenant they name, is refused on any other request, or before
the body is read, the answer is HTTP 400 for bad input and 403 for not
allowed instead, with no login challenge. A caller who has yet to name
a tenant isn't refused there: only a tool call that names none is.

Scenario Outline: the table
Given an operation that can return NotFound and SlotTaken
When a call over <surface> ends in <outcome>
Then the caller gets <answer>

Examples:
| outcome          | surface  | answer                              |
| NotFound         | Connect  | not_found                           |
| NotFound         | REST     | 404                                 |
| NotFound         | JSON-RPC | error code -32004                   |
| NotFound         | MCP      | a tool error with a message         |
| NotFound         | GraphQL  | NotFound in the payload's errors    |
| SlotTaken        | Connect  | failed_precondition                 |
| SlotTaken        | REST     | 409                                 |
| SlotTaken        | JSON-RPC | error code -32009                   |
| SlotTaken        | MCP      | a tool error with a message         |
| SlotTaken        | GraphQL  | SlotTaken in the payload's errors   |
| bad input        | Connect  | invalid_argument                    |
| bad input        | REST     | 400                                 |
| bad input        | JSON-RPC | error code -32602                   |
| bad input        | MCP      | a tool error with a message         |
| bad input        | GraphQL  | a top-level error and no data       |
| an outdated edit | Connect  | aborted                             |
| an outdated edit | REST     | 409                                 |
| an outdated edit | JSON-RPC | error code -32010                   |
| an outdated edit | MCP      | a tool error with a message         |
| an outdated edit | GraphQL  | a top-level CONFLICT error          |
| no valid token   | Connect  | unauthenticated                     |
| no valid token   | REST     | HTTP 401                            |
| no valid token   | JSON-RPC | HTTP 401                            |
| no valid token   | MCP      | HTTP 401                            |
| no valid token   | GraphQL  | HTTP 401                            |
| role not allowed | Connect  | permission_denied                   |
| role not allowed | REST     | 403                                 |
| role not allowed | JSON-RPC | error code -32003                   |
| role not allowed | MCP      | a tool error with a message         |
| role not allowed | GraphQL  | a top-level FORBIDDEN error         |
| missing scope    | Connect  | permission_denied                   |
| missing scope    | REST     | 403                                 |
| missing scope    | JSON-RPC | error code -32003                   |
| missing scope    | MCP | 403 with an insufficient_scope challenge |
| missing scope    | GraphQL  | a top-level FORBIDDEN error         |
| an unexpected failure | Connect  | internal                       |
| an unexpected failure | REST     | 500                            |
| an unexpected failure | JSON-RPC | error code -32603              |
| an unexpected failure | MCP      | a tool error saying it failed  |
| an unexpected failure | GraphQL  | a top-level unexpected error   |

Example: no code for a declared error over GraphQL
Given an operation that can return NotFound and SlotTaken
When a call over GraphQL ends in SlotTaken
Then SlotTaken is in the payload's errors
And the response holds no error code

Scenario Outline: over MCP, refused outside a tool call
When a client with <token> lists the tools, sending <header>
Then the caller gets <status>
And the answer carries no login challenge

Examples:
| token                        | header                   | status |
| a token listing no household | no Tenant-Id             | 403    |
| a token listing H only       | a Tenant-Id naming G     | 403    |
| a token listing H only       | a Tenant-Id of not-an-id | 400    |

Scenario Outline: a declared error keeps its type and fields
Given a declared error TitleTaken that carries the existing item
When an add over <surface> ends in TitleTaken
Then the body names TitleTaken
And it holds the error's message and the existing item's fields

Examples:
| surface  |
| Connect  |
| REST     |
| JSON-RPC |
| MCP      |
| GraphQL  |

Scenario Outline: a handler refuses its arguments
Given an add mutation whose handler refuses a title it can't take
And the handler wrote a note before refusing
When a caller sends such a title over <surface>
Then the caller gets <answer>
And no note was added

Examples:
| surface  | answer                        |
| Connect  | invalid_argument              |
| REST     | 400                           |
| JSON-RPC | error code -32602             |
| MCP      | a tool error with a message   |
| GraphQL  | a top-level error and no data |

Scenario Outline: requests GraphQL can't take
When a caller with a valid token sends GraphQL <request>
Then the caller gets <status> and a bad-input error
And the operation never runs

Examples:
| request                                | status |
| a GET naming a registered query        | 405    |
| a PUT with a JSON body                 | 405    |
| a POST whose body is text/plain        | 415    |
| a POST that accepts only text/html     | 406    |

Example: over REST, an outdated edit isn't a declared error
Given an operation that edits a booking and can return SlotTaken
When one call over REST ends in SlotTaken
And another is refused as outdated
Then both get 409
And only the first body names SlotTaken

Scenario Outline: what an outdated edit says
When an edit over <surface> is refused as outdated
Then its message says that the record has changed since that version
And to read it again before trying again

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |
