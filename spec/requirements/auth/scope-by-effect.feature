Feature: auth.scope-by-effect

A query needs the service's read scope, and a mutation needs its
write scope, whether it writes or destroys. A scope is named after
the service: its name, a colon, then read or write. Neither implies
the other, and a scope counts only when the token grants exactly
that name. A call without the scope it needs is refused as not
allowed, whatever the caller's roles, and changes nothing. Over MCP
that refusal is the challenge that names the missing scope.

Scenario Outline: scopes by effect
Given a service named notes
And an operation that is <effect>
When a caller whose token grants <scopes> calls it
Then the call <outcome>

Examples:
| effect      | scopes                  | outcome                   |
| a query     | notes:read              | runs                      |
| a query     | notes:write             | is refused as not allowed |
| a write     | notes:write             | runs                      |
| a write     | notes:read              | is refused as not allowed |
| destructive | notes:write             | runs                      |
| a query     | wishlist:read           | is refused as not allowed |
| a query     | no scope at all         | is refused as not allowed |
| a query     | notes:readall           | is refused as not allowed |
| a write     | notes:read xnotes:write | is refused as not allowed |
| a write     | openid notes:write      | runs                      |

Example: a refused write changes nothing
Given a service named notes and an operation that adds a note
When a caller whose token grants only notes:read calls it
Then no note was added
