Feature: deploy.no-credential-kept

Someone who later reads the setup's saved state, its output, its
logs or any repo learns nothing that lets them sign in, call the
service as anyone, change the Auth0 tenant or reach the database.
Each credential the setup makes is readable only by what uses it
(the service, Auth0's Actions or the service's script) and through
the owner's own vendor accounts; the ones the setup runs with are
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

Example: the service can't read the migration login
When the hosted service looks for the migration login's password
Then it can't read it

Example: the owner fetches the script's credential
Given a service set up by the setup
When the owner looks in their own vendor accounts
Then they find the script's credential
And the run's printed output holds no copy of it
