Feature: memberships.one-sign-in

A person has one sign-in for all the services that use the membership
service: the same account and the same internal user ID everywhere.
The sign-in page offers Google first, then Discord. Someone who
doesn't want to use an account they already have can make one with an
email address and a password there instead. Other providers, such as
Microsoft, can be added later without changing any service. Getting
into another service later, by a code or because the owner lets them
in, adds that service to the person they already are, and never makes
a second one. While the browser is still signed in, going to another
service asks for no password again, and for a code only if the person
may not use that service yet. Which services a person may use is
separate for each: a sign-in to one they may not use is refused there
and still works at the others.

Background:
Given the wishlist and the recipes both use the membership service

Example: the same person everywhere
Given Ana may use both
When Ana signs in to each
Then both tokens carry the same internal user ID

Example: what the page offers
Given the owner has handed over what each way to sign in needs
When a newcomer opens the sign-in page of the wishlist
Then it offers Google first, then Discord
And a way to sign in or sign up with an email address and password

Scenario Outline: another service later
Given Ana is a member of the wishlist
When <how>
And Ana signs in to the recipes
Then Ana is in, with the internal user ID they have in the wishlist
And the owner sees one Ana, not two

Examples:
| how                                               |
| the owner lets Ana into the recipes               |
| Ana is given a code for the recipes, and types it |

Example: an address somebody already has
Given Ana is a member of the wishlist
When the owner tries to add Ana's Google address for the recipes
Then the owner still sees one Ana, not two

Scenario Outline: the browser is still signed in
Given Ana has just signed in to the wishlist in this browser
And Ana <may> use the recipes
When Ana goes to the recipes
Then Ana types no password
And is <asked> for a code

Examples:
| may     | asked     |
| may     | not asked |
| may not | asked     |

Example: refused at one, fine at the other
Given Ana may use the wishlist and not the recipes
When Ana is refused at the recipes
And then goes back to the wishlist
Then the wishlist still lets Ana in
