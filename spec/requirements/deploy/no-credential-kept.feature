Feature: deploy.no-credential-kept

Someone who later reads the setup's saved state, its output, its
logs or any repo learns nothing that lets them sign in, call the
service as anyone, change the Auth0 tenant or reach the database.
The credentials the setup makes are readable by the service, or by
Auth0's Actions, and by nobody else; the ones it runs with are
handed to it for one run and not kept.

Scenario Outline: what the saved state and output never hold
Given a service set up by the setup
When someone reads <place>
Then it holds no <secret>

Examples:
| place                    | secret                               |
| the state folder         | database password or address with one |
| the state folder         | app secret or private key            |
| the state folder         | Auth0 Management API token           |
| the state folder         | Neon API key                         |
| the run's printed output | database password or address with one |
| the stub's Action code   | owner's user ID or the wire IDs      |

Example: a later run
Given the owner's Management API token from yesterday's run
When the owner runs the setup today
Then it asks for a fresh one
And yesterday's is nowhere in the state folder

Example: the service reads its own
When the hosted service starts
Then it has its database address without the owner passing it
