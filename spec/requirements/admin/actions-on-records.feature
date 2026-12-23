Feature: admin.actions-on-records

Wherever the admin page lists records, each one offers the operations
that act on it, with what identifies the record already filled in. An
operation that moves a record out of a state it isn't in isn't
offered on it. Where the schema and entity specs don't say which
record an operation acts on, the operation still has its own form,
and the person types the ID.

Example: removing a listed record
Given a list showing the notes Milk and Eggs
When the person chooses to remove Eggs
Then they are never asked for an ID
And Eggs is removed and Milk is not

Scenario Outline: what a state allows
Given a booking can be confirmed only while held
And cancelled while held or confirmed
When the page lists a booking that is <state>
Then it offers <offered>

Examples:
| state     | offered            |
| held      | confirm and cancel |
| confirmed | cancel only        |
| cancelled | neither            |

Example: found by something other than an ID
Given rooms are removed by their code
When the person chooses to remove the listed room 3.14
Then room 3.14 is removed without its code being typed

Example: a name that only looks right
Given a listed booking holds the ID of its room
And holding a room takes the room's code, in an argument named room
When the person opens the form for holding a room
Then the room box is empty, and the booking's room ID isn't in it

Example: a state that changed meanwhile
Given the page lists a booking as held
And someone else has cancelled it since
When the person confirms it
Then they see why it was refused
And the list no longer shows it as held

Example: an operation that names no record's kind
Given an operation takes two IDs and says of neither what it is
When the person opens it
Then it has a form with a box for each ID
