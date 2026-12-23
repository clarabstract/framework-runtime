Feature: admin.no-unmeant-change

A person using the admin page doesn't change more than they meant to.
An operation the schema says destroys runs only after they confirm it
for the record or values they see. Submitting once changes things at
most once, however shaky the connection. When a call is refused or
fails, they see why and keep what they typed, and the page never
shows a change that didn't happen.

Example: confirming a removal
When the person chooses to remove the note Eggs
Then they are asked to confirm, and Eggs is named
And nothing is removed until they do

Example: a record with no name
Given a booking has nothing but its ID to tell it from the others
When the person chooses to cancel it
Then they are asked to confirm, and its ID is shown

Example: backing out
Given the person is asked to confirm removing Eggs
When they back out
Then Eggs is still there

Example: an ordinary write
When the person fills in and submits a new note
Then it is added without a second question

Example: pressing twice
When the person presses submit twice in a row on a new note
Then one note is added

Example: the answer is lost
Given a new note was added but the answer never reached the page
When the person submits the same form again
Then there is still one such note, and the page shows it

Example: a second note on purpose
Given the person has added the note Eggs and seen it succeed
When they fill in and submit Eggs again
Then a second note Eggs is asked for

Example: refused
Given the title Eggs is taken
When the person submits a note titled Eggs with a long text
Then they see that the title is taken
And the long text is still in the form
