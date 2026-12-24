Feature: deploy.only-intended-callers

After setup, only the callers the owner meant can get a token the
service accepts: the owner, through their own sign-in, and the
service's script, through its own credential. Anyone on the internet
can reach the sign-in pages and may sign up, register a client or ask
for a token. None of that gets them a token the service lets in, or
more roles or scopes than the setup gave. The owner signs in
everywhere with one Google account, named in the service's settings
and changed there. Nothing else gets in as the owner: not another
Google account, and not a login of another kind that gives the same
email address. The admin page, where the owner gets every role, lets
in no other login. After a run the owner can have the setup check
this from outside, and it reports what each of these got: the owner,
the script, a stranger who signs up, uses a social account, uses one
that gives the owner's email address or registers a client, another
app in the Auth0 tenant, another Google account, and a password
account made with the owner's email address.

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

Example: the script can't act as the owner
When the script asks for a token with its credential
Then the token carries no CHAT role

Example: the check from outside
Given a run has finished
When the owner runs the setup's check
Then it reports each of the cases above as it found them
