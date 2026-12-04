Feature: deploy.only-intended-callers

After setup, only the callers the owner meant can get a token the
service accepts: the owner, through their own sign-in, and the
service's script, through its own credential. Anyone on the
internet can reach the sign-in pages and may sign up, register a
client or ask for a token. None of that gets them a token the
service lets in, or more roles or scopes than the setup gave.

Example: the owner
When the owner signs in through the chat app
Then the service accepts the token with the CHAT role

Example: the script
When the script asks for a token with its credential
Then the service accepts the token with the SCRIPT role

Scenario Outline: nobody else
When <who>
Then every call the service gets with what they hold is refused

Examples:
| who                                                         |
| a stranger tries to sign up                                 |
| a stranger signs in with their own social account           |
| a stranger registers a client and signs in through it       |
| a stranger signs in with a social account using the owner's email |
| another app in the tenant asks for a token for the service  |

Example: the script can't act as the owner
When the script asks for a token with its credential
Then the token carries no CHAT role

Example: the check from outside
Given a run has finished
When the owner runs the setup's check
Then it reports each of the cases above as it found them
