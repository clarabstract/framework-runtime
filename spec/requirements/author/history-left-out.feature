Feature: author.history-left-out

The history of every entity is kept unless its entity spec says
otherwise. A spec can leave single properties out of it or, with a
reason, the whole entity. When an entity's changes are likely to take
up so much of the database that they crowd out the service's own data,
whoever approves the spec is told before they approve it, and advised
what to leave out: the properties that take the space, and the whole
entity only where nothing worth keeping would remain. The choice is
theirs. The record of who ran what can't be left out, so they are told
when that alone would take up too much. A spec written in a version of
the format from before histories were kept asks for none until it
moves to a newer one.

Example: a spec that says nothing
Given an entity spec that says nothing about history
When it is approved
Then the entity's history is kept, every property included

Scenario Outline: leaving something out
Given an entity spec that leaves <part> out, giving <reason>
When the spec is checked
Then it is <outcome>

Examples:
| part                        | reason    | outcome                 |
| the note's text             | no reason | accepted                |
| the whole entity            | a reason  | accepted                |
| the whole entity            | no reason | refused, asking for one |
| a property the entity lacks | no reason | refused, naming it      |

Example: a spec in the older format
Given an entity spec in the version of the format before this one
And it says nothing about history
When a service with that spec and no history starts
Then it starts

Scenario Outline: a history that would take too much space
Given <entity>
And one operation a day that <changes>
When the entity's spec is presented for approval
Then the person is told that its history would take too much space
And is advised to leave out <advice>

Examples:
| entity | changes | advice |
| 1,000 pages with a title and rendered text of 100 KB | replaces every page's rendered text | the rendered text, not the whole entity |
| 10,000 vehicles with an owner, mileage and fuel | sets every vehicle's mileage and fuel | mileage and fuel, not the whole entity |
| 10,000 readings that hold a temperature and nothing else | sets every reading's temperature | the whole entity |

Example: many operations, whatever the history keeps
Given 10,000 vehicles, each updated every minute by its own call
When the entity's spec is presented for approval
Then the person is told that who ran what would take too much space
And that leaving out history doesn't help with that

Scenario Outline: a history that takes little space
Given <entity>
When the entity's spec is presented for approval
Then the person isn't warned about its history

Examples:
| entity                                                     |
| a wishlist of 200 items that each change four times        |
| 100 pages of 100 KB, each with one word edited once a day  |

Example: told, and keeping it anyway
Given the person was told that an entity's history takes much space
When they approve the spec with the history kept
Then the history is kept
