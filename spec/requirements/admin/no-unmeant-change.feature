Feature: admin.no-unmeant-change

A person using the admin page doesn't change more than they meant to.
An operation the schema says destroys runs only after they confirm it
for the record or values they see. An edit replaces only what they
were shown: if somebody else has changed the record since, nothing is
saved, and the person sees what changed, where they may read the
record, and can go on from there. Submitting once changes things at
most once, however shaky the connection. When a call is refused or
fails, they see why and keep what they typed, and the page never shows
a change that didn't happen.

Example: confirming a removal
When the person chooses to remove the note Eggs
Then they are asked to confirm, and Eggs is named
And nothing is removed until they do

Example: a record whose label is empty
Given a booking whose label comes out empty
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
Given adding a note isn't declared idempotent
And a new note was added but the answer never reached the page
When the page stops waiting for it
Then the page has sent it once, and there is one such note
And the person is told it isn't known whether the note was added
And what they typed is still there

Example: sending again after a lost answer
Given adding a note isn't declared idempotent
And the page doesn't know whether the note Eggs was added
When the person goes back to the form to send it again
Then they are warned that there may be two such notes
And nothing is sent until they submit it

Example: the answer to an idempotent change is lost
Given renaming a note is declared idempotent
And a rename to Eggs was made but the answer never reached the page
When the connection is back a few seconds later
Then the page shows that it worked, and the note is named Eggs
And the person wasn't asked to send it again

Example: a second note on purpose
Given the person has added the note Eggs and seen it succeed
When they fill in and submit Eggs again
Then a second note Eggs is asked for

Example: refused
Given the title Eggs is taken
When the person submits a note titled Eggs with a long text
Then they see that the title is taken
And the long text is still in the form

Example: somebody else changed the record
Given the person has the note Milk open to rename it
And somebody else renames it to Bread
When the person renames it to Eggs
Then the note is still Bread
And the person sees that it is now called Bread
And Eggs is still in the form

Example: somebody else changed another value
Given the person has the note Milk open to rename it
And somebody else changes its colour to red
When the person renames it to Eggs
Then the note is still Milk
And the person sees that its colour is now red

Example: the list was read again while the form was open
Given the person has the note Milk open to rename it
And somebody else renames it to Bread
And the page has since read its list of notes again
When the person, whose form still started from Milk, submits Eggs
Then the note is still Bread
And the person sees that it is now called Bread

Example: going on after somebody else's change
Given the person's rename to Eggs was refused
And they were shown that the note is now called Bread
When they submit Eggs again
Then the note is Eggs

Example: changed again in between
Given the person was shown that the note is now called Bread
And somebody else then renames it to Butter
When the person submits Eggs again
Then the note is still Butter, and they see that

Example: the page's own lost answer isn't somebody else
Given renaming a note is declared idempotent
And a rename to Eggs was made but the answer never reached the page
When the page sends it again by itself
Then the page shows that it worked
And the person isn't told that somebody else changed the note
