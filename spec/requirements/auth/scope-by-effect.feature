Feature: auth.scope-by-effect

A query needs the service's read scope, and a mutation needs its
write scope, whether it writes or destroys. Neither scope implies
the other. A call without the scope it needs is refused as not
allowed, whatever the caller's roles.

Scenario Outline: scopes by effect
Given a service named notes
And an operation that is <effect>
When a caller whose token grants <scopes> calls it
Then the call <outcome>

Examples:
| effect      | scopes        | outcome                   |
| a query     | notes:read    | runs                      |
| a query     | notes:write   | is refused as not allowed |
| a write     | notes:write   | runs                      |
| a write     | notes:read    | is refused as not allowed |
| destructive | notes:write   | runs                      |
| a query     | wishlist:read | is refused as not allowed |
