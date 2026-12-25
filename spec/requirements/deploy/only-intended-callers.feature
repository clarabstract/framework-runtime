Feature: deploy.only-intended-callers

After setup, only the callers the owner meant can get a token the
service accepts: the owner, through their own sign-in, the service's
script, through its own credential, and, for a service that takes its
tenancy groups from the membership service, the people the owner let
into that service. Anyone on the internet can reach the sign-in pages
and may sign up, register a client, show a client's description or
ask for a token. None of that gets them a token the service lets in,
or more roles or scopes than the setup gave. On a service with the stub, the owner signs in with
one Google account, named in the service's settings and changed
there. Nothing else gets in as the owner because of its address: not
another Google account, and not a login of another kind that gives
the same email address. On a service that takes its tenancy groups
from the membership service, a way to sign in that was added to the
owner's account on purpose also gets in. On a service with the stub,
the admin page gives every role to the owner's login and to nobody
else. On a service that takes its tenancy groups from the membership
service, it gives every role to a person the owner made an admin of
that service, only in the tenancy groups they belong to. The owner
gets in there the same way, as a person the membership service knows;
the account named in the settings gives nothing there by itself.
After a run the owner can have the setup check this from outside, and
it reports what each of these got: the owner, the script, a stranger
who signs up, uses a social account, uses one that gives the owner's
email address, registers a client or shows a description the owner
didn't name, another app in the Auth0 tenant, another Google account,
and a password account made with the owner's email address.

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
| a stranger shows a description the owner didn't name        |
| a stranger signs in with a social account using the owner's email |
| another app in the tenant asks for a token for the service  |

Example: the script can't act as the owner
When the script asks for a token with its credential
Then the token carries no CHAT role

Rule: a service with the stub
Example: the owner
When the owner signs in through the chat app
Then the service accepts the token with the CHAT role

Scenario Outline: one account gets in as the owner
When someone signs in through the chat app or on the admin page
And they use <login>
Then <outcome>

Examples:
| login                                          | outcome                               |
| the owner's Google account                     | the service accepts their token       |
| another Google account                         | they get no token the service accepts |
| a password account made with the owner's email | they get no token the service accepts |

Example: naming another account
Given the service's settings now name a different Google account
When the setup has run again
Then that account gets in as the owner, on the admin page too
And the account named before gets no new token the service accepts

Example: the check from outside
Given a run has finished
When the owner runs the setup's check
Then it reports each of the cases above as it found them

Rule: a service that takes its groups from the membership service
Background:
Given the owner made Ana an admin and Ben a member of the service
And let Cleo into another service only

Scenario Outline: the people the owner let in
When <who> signs in <where>
Then <outcome>

Examples:
| who  | where                | outcome                             |
| Ana  | on the admin page    | the service accepts every role      |
| Ana  | through the chat app | the service accepts the CHAT role   |
| Ben  | through the chat app | the service accepts the CHAT role   |
| Ben  | on the admin page    | they get the CHAT role and no other |
| Cleo | through the chat app | they get no token                   |
| Cleo | on the admin page    | they get no token                   |

Example: the account in the settings gives nothing by itself
Given the settings name a Google account the owner never let in
When someone signs in with it on the admin page
Then they get no token

Example: another way the owner added on purpose
Given the owner, an admin of the service, added Discord to their account
When the owner signs in with that Discord account on the admin page
Then the service accepts every role
