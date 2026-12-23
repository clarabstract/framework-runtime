Feature: admin.forms-like-graphql

On the admin page, an operation's form has the structure of the query
or mutation it runs, so a person who knows the schema recognises it at
a glance: the operation by its name, with its arguments inside it, and
inside those whatever the schema nests there, then the fields that
come back, nested the same way. Names and order are the schema's. Each
value's type shows in the control that takes it, with a label where
the control alone doesn't tell. GraphQL's punctuation isn't copied,
and the person never has to write any.

Example: a mutation
Given a mutation addNote takes a title and then a list of tags
When a person opens its form
Then it is headed addNote, and shown to be a mutation
And title and tags are inside it, in that order

Example: a nested input
Given holdRoom takes a slot, an input with a start and an end
When a person opens its form
Then start and end sit inside slot, not beside it

Scenario Outline: a type seen in its control
Given an operation takes an argument that is <type>
When a person opens its form
Then the argument is given with <control>

Examples:
| type                       | control                           |
| a Boolean                  | something that is on or off       |
| an enum of three values    | a choice of those three           |
| a list of String           | as many text entries as they like |
| a Date                     | something that takes only a date  |

Example: a type its control doesn't tell
Given an operation takes an ID and a String, both typed as text
When a person opens its form
Then they can tell which of the two is the ID

Example: required or not
Given addNote needs a title and can do without tags
When a person opens its form
Then they can tell that title is required and tags isn't

Example: what comes back
Given the query listNotes returns notes, each with a title and tags
When a person runs it
Then the title and tags are shown inside notes, by those names

Example: names stay as they are
Given an argument named roomCode
When a person opens the form that takes it
Then it is called roomCode there, not Room code

Example: no GraphQL to write
Given a mutation with a list argument and a nested input
When a person fills in its form and submits it
Then it runs with those values
And the person has typed no braces, quotes or commas of GraphQL's
