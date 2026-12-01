Feature: author.reserved-argument-names

The argument names the framework adds to operations, idempotencyKey
and tenant, are reserved. A service whose schema gives an operation
an argument of either name refuses to start, naming the operation
and the argument, whichever surfaces it turns off.

Scenario Outline: reserved names
Given a mutation addNote with an argument named <name>
When the service starts
Then it <outcome>

Examples:
| name           | outcome                                   |
| idempotencyKey | refuses to start, naming addNote and it   |
| tenant         | refuses to start, naming addNote and it   |
| tenantName     | starts                                    |

Example: a surface turned off doesn't free the name
Given a service that turns MCP off
And a query listNotes with an argument named tenant
When the service starts
Then it refuses to start, naming listNotes and tenant
