Feature: memberships.fixed-household

A service that doesn't take its tenancy groups from the membership
service has the stub installed instead, and its tokens carry one
fixed household. The membership service itself is always such a
service. The owner's own login gets it with the role CHAT, and that
service's script credential gets it with the role SCRIPT; the two
role names are the stub's own. Signed in on the service's admin page,
the owner's login gets it with every role the service declares, and a
sign-in anywhere else never does. The owner's login is refused at
that service while any other identity is linked to the owner's Auth0
user, even one of the owner's own, because the stub can't tell which
of them signed in. Each of those tokens carries an internal user ID,
never only the provider's own, and marks the household as the default
tenant. The stub writes all of this under the claim names and in the
shapes the service's token check reads, so the service sees the
caller the stub meant. Any other login or credential, whatever email
address it gives, and any token for another service, gets no
household and no internal user ID.

Example: the owner
When the owner logs in for the service through the chat app
Then the token lists the household with the CHAT role only
And it marks the household as the default
And it carries the owner's internal user ID

Example: the service reads what the stub wrote
Given a service that declares the roles CHAT and SCRIPT
When the owner calls a CHAT-only operation with their token
Then it runs in the household as the owner's internal user ID

Example: the script
When the script gets a token with its client credential
Then the token lists the household with the SCRIPT role only
And it marks the household as the default
And it carries the script's internal user ID

Example: the owner on the admin page
Given a service that declares the roles CHAT, SCRIPT and AUDITOR
When the owner signs in on the service's admin page
Then the token lists the household with all three roles
And it carries the owner's internal user ID

Example: the admin page doesn't widen the chat app
Given the owner is signed in on the service's admin page
When the owner logs in for the service through the chat app
Then the token lists the household with the CHAT role only

Scenario Outline: another identity linked to the owner's user
Given <identity> is linked to the owner's Auth0 user
When the owner logs in for the service through <app>
Then the login is refused, and no token is given

Examples:
| identity                          | app            |
| another account of the owner's    | the chat app   |
| another account of the owner's    | the admin page |
| an account the owner doesn't have | the chat app   |
| an account the owner doesn't have | the admin page |

Example: the linked identity is removed
Given the owner's login was refused because of a linked identity
When that identity is unlinked
And the owner logs in again through the chat app
Then the token lists the household with the CHAT role only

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
| someone else signing in on the service's admin page   |

Example: a linked identity and other services
Given another account is linked to the owner's Auth0 user
When the owner gets a token for a service the stub isn't installed for
Then the login isn't refused, and the token lists no household

Example: other services
When the owner gets a token for a service the stub isn't installed for
Then the token lists no household

Example: the membership service itself
When the owner signs in on the membership service's own admin page
Then the token lists the household with every role it declares

Example: a service that takes its groups from elsewhere
Given a service that uses the membership service instead
And the owner was never added there
When the owner logs in for it through the chat app
Then the stub adds no household to whatever they get
