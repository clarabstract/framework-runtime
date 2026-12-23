Feature: author.entity-label

Every entity spec says how a person would recognise one of its
records: a label, written as text with the record's own properties in
it. The runtime gives the label out with the rest of what it says
about an entity, so anything that has to name a record can. A service
with an entity that has no label, or whose label needs a property the
schema doesn't return, doesn't start.

Example: a label of several properties
Given rooms are labelled by their code and then their name
When something asks the runtime about the room entity
Then it is told the label is the code, a space and the name

Example: an entity with no label
Given a service whose booking entity gives no label
When the service is started
Then it refuses to start, and says booking has no label

Example: a label nobody can be shown
Given rooms are labelled by a code the schema leaves out of a room
When the service is started
Then it refuses to start, and names the room's code
