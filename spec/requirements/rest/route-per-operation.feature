Feature: rest.route-per-operation

Each operation is one route named after it. A query answers GET,
and POST for inputs too deep for a query string; a mutation answers
only POST. A GET's answer is for the caller's own cache only. An
OpenAPI 3.1 document generated from the schema describes every
route, its parameters and its responses, each declared error
included.

Scenario Outline: methods
When a caller sends <method> to the route of <operation>
Then it <outcome>

Examples:
| method | operation  | outcome                          |
| GET    | a query    | runs                             |
| POST   | a query    | runs, with its JSON body as input |
| POST   | a mutation | runs                             |
| GET    | a mutation | is refused, and nothing changes  |
| GET    | no such op | is not found                     |

Example: a GET's answer is for its caller alone
When a caller in household A lists items over REST
Then the answer forbids shared caches from storing it

Example: the OpenAPI document
When a caller with a valid token fetches the OpenAPI document
Then it is valid OpenAPI 3.1
And it lists every operation's route with its parameters
And each route lists its declared errors with their status codes
