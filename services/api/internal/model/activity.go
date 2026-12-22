package model

import "time"

// The kinds of change the crew sees under "What changed". A journal is private
// by default, so nothing about it is ever recorded here.
const (
	ActivityMemberJoined = "memberJoined"
	ActivityStopAdded    = "stopAdded"
	ActivityStopMoved    = "stopMoved"
	ActivityCommentAdded = "commentAdded"
	ActivityPollCreated  = "pollCreated"
	ActivityExpenseAdded = "expenseAdded"
	ActivityBookingAdded = "bookingAdded"
	ActivityMeetPoint    = "meetPoint"
	ActivityTaskAdded    = "taskAdded"
	ActivityTaskDone     = "taskDone"
)

// Activity is one thing someone did on a trip.
type Activity struct {
	ID       string
	Kind     string
	ActorUID string
	// Subject is the thing's name as it was then, such as a place or a question.
	Subject string
	// TargetID is the thing, or for a comment the stop or trip it is on.
	TargetID string
	// Date is the day a stop moved to.
	Date string
	At   time.Time
}
