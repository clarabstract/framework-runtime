Feature: errors.no-internals

A failure nobody declared, such as a bug, a database error or a
timeout, reaches the caller on every surface as a generic internal
error with no stack trace, SQL, constraint name or stored value in
it. The server's log records it with enough to find the cause, and
never any part of the caller's token.

Scenario Outline: a database error stays inside
Given a handler that fails with a unique-key error quoting a value
When a caller calls it over <surface>
Then the caller gets <answer>
And nothing in the response mentions the constraint or the value
And the server's log records the failure
And the log holds no part of the caller's token

Examples:
| surface  | answer                        |
| Connect  | internal                      |
| REST     | 500                           |
| JSON-RPC | error code -32603             |
| MCP      | a tool error saying it failed |
| GraphQL  | a top-level unexpected error  |
