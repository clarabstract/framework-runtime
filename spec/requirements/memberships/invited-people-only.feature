Feature: memberships.invited-people-only

Nobody gets into a service because they signed in: the owner has to
have let them into that service. The owner does it in one of two
ways. They add the person by Google address, who then gets in by
signing in with that Google account, with nothing to fill in, unless
an account that signs in another way already has that address. Or
they give the person an invite code, which the person types once, on
a screen that asks for it when they first sign in to a service they
can't use yet, whichever way they sign in. Either way the owner has
chosen which services it opens, and for each whether the person is an
admin or a member of it. They join the one tenancy group there is,
without the owner having to pick it. From then on the person is known
by the account they signed in with and not by its address, so someone
who gets the address later doesn't get in as them, and a login of any
other kind that gives the same address never does. A code works for
one person, and stops working after 30 days or when the owner
withdraws it; an address the owner added stops working the same way
if nobody has signed in with it. Anyone else gets no token, and is
told that they need an invite, but not whether a code or an address
was ever good.

Example: added by address
Given the owner added ana@example.com to the wishlist as a member
When Ana signs in to it with the Google account of that address
Then Ana is in, as a member
And was asked for nothing but the Google account

Example: an invite code
Given a code that makes someone an admin of the wishlist
And a member of the recipes
When Ben first signs in to the wishlist, with Discord, and types it
Then Ben is in the wishlist as an admin
And signing in to the recipes lets Ben in as a member, with no code

Example: nobody chose a tenancy group
Given the one tenancy group is called Home
When Ana gets in by address and Ben by code
Then both are in Home, which the owner was never asked about

Example: signing in isn't enough
Given the owner let Ana into the recipes only
When Ana signs in to the wishlist
Then Ana is asked for a code
And without one gets no token

Scenario Outline: a code that opens nothing
When someone the owner doesn't know signs in and types <code>
Then they get no token
And are told only that they need an invite, in the same words

Examples:
| code                                   |
| a code someone else has used           |
| a code made 31 days ago                |
| a code the owner withdrew              |
| a code that opens another service only |
| a code that never existed              |

Example: a code late in its life
Given a code made 29 days ago that nobody has used
When Ben types it on first signing in
Then Ben is in

Example: one code, two people at once
Given a code for the wishlist
When Ben and Cleo type it at the same moment
Then exactly one of them is in

Scenario Outline: an address that opens nothing
Given the owner added ana@example.com to the wishlist <when>
When Ana first signs in with the Google account of that address
Then Ana gets no token, and is told that they need an invite

Examples:
| when                       |
| 31 days ago                |
| and has since withdrawn it |

Scenario Outline: the right address on the wrong login
Given the owner added ana@example.com to the wishlist
When someone signs in with <login>
Then they get no token
And the address still waits for Ana

Examples:
| login                                             |
| a Discord account with ana@example.com verified   |
| a password account with ana@example.com verified  |
| a Google account whose address is ben@example.com |

Example: the address moves to someone else
Given Ana got in with a Google account at ana@example.com
And that address now belongs to another Google account
When the other account signs in to the wishlist
Then it doesn't get in as Ana, and gets no token

Example: an added address that an account already has
Given Ben's account signs in with Discord and has ben@example.com
And the owner added ben@example.com to the wishlist before that
When someone signs in with the Google account of that address
Then they are told an account has it, and get no token

Example: the person's own address changes
Given Ana got in with a Google account at ana@example.com
And that account's address is now ana@example.org
When Ana signs in with it
Then Ana is in, as the same person
