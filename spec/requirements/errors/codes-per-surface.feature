Feature: errors.codes-per-surface

Each outcome of a call comes out with the code one table gives for
its surface, and a declared error also carries its type name and
its fields in the body on every surface. A caller branches on the
type name, which is the same everywhere; the code is only coarse.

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
| no valid token   | Connect  | unauthenticated                     |
| no valid token   | REST     | HTTP 401                            |
| no valid token   | JSON-RPC | HTTP 401                            |
| no valid token   | MCP      | HTTP 401                            |
| no valid token   | GraphQL  | HTTP 401                            |
| role not allowed | Connect  | permission_denied                   |
| role not allowed | REST     | 403                                 |
| role not allowed | JSON-RPC | error code -32003                   |
| role not allowed | MCP      | a tool error with a message         |
| role not allowed | GraphQL  | a top-level PERMISSION_DENIED error |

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
