Feature: memberships.several-ways-to-sign-in

A person has one account, which is who they are to every service,
with their profile, tenancy groups and history on it. An account has
one or more ways to sign in, such as Google or Discord, or an email
address and a password kept as a way back in, and each of them gets
the person in as the same user. A way to sign in is only ever added
on purpose, by someone who shows they can already get into the
account. For now that takes a code the owner made for it, which they
type when they first sign in the new way. When someone signs in a new
way and the provider vouches for an address that an account already
has, they are told that they have one and which provider it signs in
with, so that they can sign in that way, which gets them in as before
and adds nothing, or type a code made for it. The matching address
alone never lets anyone in or adds anything. A verified email address
belongs to one account at most. So a new sign-in with an address that
an account already has is either added to that account or refused,
even with a good invite code; it never becomes a second account. An
address counts only once it is verified, by the provider or by a
message we send to it. When a provider such as Discord gives an
address without vouching for it, the person is told so and chooses:
verify it with that provider and sign in again, or have us send a
message to the address, verify it with that, and go on. Someone who
signs up with an email address and a password always gets our
message. Whoever made a password for an address they don't hold gets
nothing from it, then or after the address's holder takes the
password over. That is asked once: a later sign-in with the same
account and address doesn't ask again, even if the provider still
doesn't vouch for it. Verifying an address that another account has
is treated like any other match, so it never lets anyone into that
account. When a way to sign in that an account already has later
gives a different address, the person still gets in as themselves;
the account takes the new address only once it is verified and no
other account has it, and no other account loses anything. An address
stays with its account when that account is removed, unless the owner
lets go of it on purpose, such as after the wrong person used a code.
Someone in no account yet gets in nowhere with an address that isn't
verified, even with a good code. A code made for an account works
once and for one day, only for a sign-in that belongs to no account
yet. A way to sign in can be taken off an account again, but not the
last one, and then it gets nobody in.

Scenario Outline: the same person each way
Given Ana's account signs in with each of these
When Ana signs in with <way>
Then the token carries Ana's one internal user ID
And lists Ana's tenancy groups

Examples:
| way                            |
| Google                         |
| Discord                        |
| the email address and password |

Rule: adding a way to sign in
Background:
Given Ana's account signs in with Google only, at ana@example.com

Example: a code for the account
Given the owner made a code for Ana's account
When Ana signs in with a Discord account at another address
And types the code
Then Ana is in, as the same person
And the next sign-in with that Discord account asks for no code

Scenario Outline: the same address isn't enough
When someone signs in with <login>, verified as ana@example.com
Then they get no token
And are told that an account has that address and signs in with Google
And Ana's account still signs in with Google only

Examples:
| login                  |
| a Discord account      |
| a password account     |
| another Google account |

Example: a good invite doesn't make a second account
Given a good invite code
When someone signs in with Discord, verified as ana@example.com
And types it
Then they get no token, and there is still one account
And the invite code still works for somebody else

Example: signing in the way they were told
Given Ana was told that the address belongs to an account
When Ana signs in with Google
Then Ana is in, as before
And the Discord account Ana tried first still gets nobody in

Example: the same address, with a code for the account
Given the owner made a code for Ana's account
When Ana signs in with a Discord account verified as ana@example.com
And types the code
Then Ana is in, as the same person

Scenario Outline: a code for an account that adds nothing
Given a code for Ana's account <state>
When someone types it on signing in with <login>
Then that login isn't added to Ana's account

Examples:
| state              | login                           |
| that was used once | a Discord account in no account |
| made 25 hours ago  | a Discord account in no account |
| made an hour ago   | the Discord account Ben uses    |

Rule: an address counts only once it is verified
Background:
Given Ben has a good invite code and is in no account yet
And Ben's Discord account gives ben@example.com without vouching for it

Example: Ben is told, and chooses
When Ben signs in with Discord
Then Ben is told that Discord doesn't vouch for the address
And can choose to verify it with Discord and sign in again
And can choose to have us send a message to it

Example: verified by our message
When Ben signs in with Discord and chooses the message
And does what it says
Then Ben goes on in the same sign-in, and the invite code gets Ben in

Example: verified with the provider
Given Ben has since verified the address with Discord
When Ben signs in with Discord again
Then no message is sent, and the invite code gets Ben in

Example: not verified at all
When Ben signs in with Discord and never does what the message says
Then Ben gets no token, even with the invite code
And the invite code still works

Example: asked once
Given Ben got in after our message, and Discord still doesn't vouch
When Ben signs in with Discord a week later
Then Ben is in, and is asked nothing about the address

Example: a password account
When Ben makes an account with ben@example.com and a password
Then our message goes to that address
And Ben gets no token until it is verified

Example: our message verifies somebody else's address
Given ben@example.com already belongs to Cleo's account
When Ben verifies it by our message on signing in with Discord
Then Ben is told that an account has it, and gets no token
And nothing is added to Cleo's account

Example: a password on an address somebody doesn't hold
Given someone made a password account with ben@example.com
And was refused, because they never got our message
When Ben resets that password, answers our message and gets in
Then the first person's browser gets nobody in as Ben

Example: a way to sign in changes its address
Given Ben got in with Discord at ben@example.com
And that Discord account now gives cleo@example.com, which Cleo has
When Ben signs in with Discord
Then Ben is in, as the same person
And cleo@example.com still belongs to Cleo's account

Example: one address, two newcomers at once
Given two people in no account, each with a good invite code
And logins of two kinds, both verified as dee@example.com
When both sign in at the same moment
Then one account has the address, and one of them gets no token

Rule: taking a way to sign in off again
Example: it gets nobody in
Given Ana's account signs in with Google and Discord
When Discord is taken off it
Then that Discord account no longer gets in as Ana
And Google still does

Example: the last one stays
Given Ana's account signs in with Google only
When the owner tries to take Google off it
Then it is refused, and Ana still gets in with Google

Example: the address of a removed account
Given Ana's account at ana@example.com was removed
When someone signs in with that address and a good invite code
Then they get no token
But once the owner lets go of the address the code gets them in
And they are a new person
