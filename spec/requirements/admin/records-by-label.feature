Feature: admin.records-by-label

The admin page calls every record by the label its entity spec gives:
in lists, when asking to confirm, and where another record links to
it. A linked record's label comes from a query of the service's own
that finds it by its ID. Without one the person may run, or where a
label comes out empty, the page shows the ID.

Example: a listed record
Given rooms are labelled by their code and then their name
When the page lists the room 3.14, called Pi
Then it is shown as 3.14 Pi

Example: a linked record
Given a booking links to the room labelled 3.14 Pi
And the service has a query that finds a room by its ID
When the page shows the booking
Then its room is shown as 3.14 Pi

Scenario Outline: a linked record that can't be looked up
Given a booking links to a room
And <reason>
When the page shows the booking
Then its room is shown by its ID
And the rest of the booking is shown as usual

Examples:
| reason                                                  |
| the service has no query that finds a room by its ID    |
| the person's roles don't allow the query that finds one |
| the query that finds one fails                          |

Example: an empty label
Given notes are labelled by their title, which can be left out
When the page lists a note with no title
Then it is shown by its ID
