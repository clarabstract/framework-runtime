Feature: memberships.fixed-household

Until the membership store exists, tokens for the service the stub
is installed for carry one fixed household. The owner's own login
gets it with the chat role, and that service's script credential
gets it with the script role. Each of those two tokens carries an
internal user ID, never only the provider's own, and marks the
household as the default tenant. Any other login or credential,
whatever email address it gives, and any token for another
service, gets no household and no internal user ID.

Example: the owner
When the owner logs in for the service
Then the token lists the household with the CHAT role only
And it marks the household as the default
And it carries the owner's internal user ID

Example: the script
When the script gets a token with its client credential
Then the token lists the household with the SCRIPT role only
And it marks the household as the default
And it carries the script's internal user ID

Scenario Outline: nobody else gets the household
When <who> gets a token for the service
Then the token lists no household
And it carries no internal user ID
And every call with it is refused as unauthenticated

Examples:
| who                                                   |
| someone else logging in with their own account        |
| someone signing up another way with the owner's email |
| another client credential allowed the service         |

Example: other services
When the owner gets a token for a service the stub isn't installed for
Then the token lists no household
