Feature: auth.roles-allowed

An operation runs only for a caller who holds, in the request's
tenant, one of the roles the operation allows. Anyone else is
refused as not allowed on every surface, and nothing changes. An
operation that allows no roles at all stops the service from
starting.

Scenario Outline: who may call
Given an operation that allows <allowed>
When a caller holding <held> calls it
Then the call <outcome>

Examples:
| allowed      | held         | outcome                   |
| CHAT         | CHAT         | runs                      |
| CHAT         | SCRIPT       | is refused as not allowed |
| CHAT         | no roles     | is refused as not allowed |
| CHAT         | CHAT, SCRIPT | runs                      |
| CHAT, SCRIPT | SCRIPT       | runs                      |

Example: a refused write changes nothing
Given an operation that adds a note and allows only CHAT
When a caller holding SCRIPT calls it
Then no note was added

Example: two operations in one GraphQL document
Given one mutation allowed to CHAT and another only to SCRIPT
When a caller holding CHAT sends one document calling both
Then the one allowed only to SCRIPT never runs

Scenario Outline: an operation with no roles
Given a schema with a <kind> that declares no allowed roles
When the service starts
Then it refuses to start, naming the <kind>

Examples:
| kind     |
| mutation |
| query    |
