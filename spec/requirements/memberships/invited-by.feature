Feature: memberships.invited-by

For every person it is recorded who invited them, by which code or
address, and when, from the first person on. That is written when the
person is made and never changes or goes away, not when the code is
used up, lapses or is withdrawn, and not when the person or the one
who invited them is removed. So when somebody turns out to be a bad
actor, the owner can see who let them in, who else that person let
in, and follow it up to the root and down to everyone below. The
owner sees it on each person, and can list the people someone
invited.

Scenario Outline: written from the start
When Ana first gets in by <way>
Then Ana's record says the owner invited Ana, by <way>, and when

Examples:
| way                            |
| the address the owner added    |
| the invite code the owner made |

Scenario Outline: it stays
Given Ben got in by an invite code on 3 January
When <later>
Then Ben's record still says who invited Ben and by which code
And that it was on 3 January

Examples:
| later                                            |
| the code's 30 days have passed                   |
| the owner tries to withdraw the code             |
| Ben is let into another service by a second code |
| Ben is taken out of every service                |
| Ben is removed altogether                        |

Example: everyone somebody let in
Given the owner invited Ana and Ben, and Ana was removed since
When the owner lists the people they invited
Then the list has Ana and Ben

Example: up to the root
When the owner looks at Ben's record and at their own
Then Ben's says the owner invited Ben
And the owner's says that nobody did
