Feature: memberships.owner-manages

The owner runs all of this from the membership service's own admin
page: sees the services it answers for, each of which appears there
by itself the first time someone tries to sign in to it, names the
tenancy group, adds people by address, makes and withdraws invite
codes, sees who belongs where, who may use which service and which
codes and addresses are still waiting, changes someone between admin
and member of a service, makes a code that adds a way to sign in to
someone's account, takes one off again, lets go of a removed
account's address so that somebody else can use it, and takes a
person out of a service. Taking a person out altogether also ends
every address and account code still waiting for them. When a service
moves over from the stub, the owner can give the tenancy group and
their own account the IDs its data already has. A code is shown once,
when it is made, and is never kept in a form that would let someone
who reads the database use it. Nobody else can see or change any of
it, whatever service they are an admin of. The owner can always get
in there, even when every other service's sign-in is failing.

Example: what is still waiting
Given the owner added ana@example.com and made an invite code
And nobody has used either
When the owner looks at what is waiting
Then both are there, each with the services it opens and until when
And the code itself isn't shown

Example: a code is shown once
When the owner makes an invite code
Then it is shown to them
And nothing the page can do afterwards shows it again

Example: reading the database
Given an unused invite code and an unused code for Ana's account
When someone reads everything that is stored
Then nothing they find gets anyone in when typed as a code

Scenario Outline: nobody else
When <who> tries to <what>
Then it is refused, and nothing is shown or changed

Examples:
| who                                    | what                  |
| an admin of the wishlist, on this page | list the people       |
| an admin of the wishlist, on this page | make an invite code   |
| a member of the wishlist, on this page | list the services     |
| the wishlist's script, with its token  | let someone in        |
| the membership Action, by credential   | make an invite code   |
| someone with no token                  | list the invite codes |

Example: a new service appears by itself
Given the recipes were just set up to use the membership service
When someone first tries to sign in to the recipes
Then the owner sees the recipes here, and can let people in
And typed neither its name nor its address on this page

Example: taking a person out altogether
Given Ana has a code for their account waiting
And ana@example.com was added for the recipes and is still waiting
When the owner takes Ana out altogether
Then neither the code nor the address gets anyone in

Example: taking a person out of one service
Given Ana may use the wishlist and the recipes
When the owner takes Ana out of the recipes
Then Ana still gets into the wishlist

Example: a service moves over from the stub
Given the wishlist's items are kept under one household ID
And under the owner's user ID
When the owner gives the tenancy group and their own account those IDs
And the wishlist then takes its tenancy groups from here
Then the owner signs in to it and sees the same items as before

Example: when nothing else works
Given the membership Action can't reach the membership service
And so every other sign-in fails
When the owner signs in on this admin page
Then they are in, and can still take a person out of a service
