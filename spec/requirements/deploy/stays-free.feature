Feature: deploy.stays-free

Hosting services set up this way never costs the owner money,
whatever traffic anyone sends them. Where staying free means a
service stops answering until the vendor's allowance renews, it
stops answering rather than being charged for. Every service the
owner sets up shares the same allowances, so what one uses counts
against the others.

Example: no traffic
Given a service set up and left with no callers for a month
Then the month's bill for it is zero

Example: a flood of requests
Given a stranger sends requests to a service without pause
When the month's Cloud Run use reaches $1 at list price
Then every hosted service stops answering until the next month
And the month's bill is zero

Example: tiny requests
Given a stranger sends 3 million requests that each end at once
Then no more than the free 2 million are ever served in the month

Example: the database's allowance runs out
Given a service whose database has used its month's compute
Then the service's calls fail until the next month
And nothing is billed

Example: a second service
Given one service already set up
When the owner sets up a second
Then a flood sent to either one stops both before any charge
And the two services' credentials stay within the free secrets

Example: images pile up
Given ten runs of the setup, each with a new image
Then the stored images stay within the free storage

Example: a setup that can't stay free
Given the Auth0 tenant already has its free number of Actions
When the owner sets up another service
Then the run stops before creating anything, saying which limit
