use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SandboxState {
    Requested,
    Validating,
    Reserved,
    Preparing,
    Starting,
    Ready,
    Stopping,
    Stopped,
    Destroyed,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SandboxRecord {
    pub vm_id: String,
    pub state: SandboxState,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReconciliationAction {
    Adopt,
    Start,
    Stop,
    Destroy,
    Quarantine,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReconciliationDecision {
    pub vm_id: String,
    pub action: ReconciliationAction,
}

pub fn reconcile(
    desired: &[SandboxRecord],
    observed: &[SandboxRecord],
    unknown_observed: bool,
) -> Vec<ReconciliationDecision> {
    let mut decisions = Vec::new();

    for record in observed {
        if desired.iter().all(|wanted| wanted.vm_id != record.vm_id) {
            decisions.push(ReconciliationDecision {
                vm_id: record.vm_id.clone(),
                action: if unknown_observed {
                    ReconciliationAction::Quarantine
                } else {
                    ReconciliationAction::Destroy
                },
            });
        }
    }

    for wanted in desired {
        let Some(actual) = observed.iter().find(|record| record.vm_id == wanted.vm_id) else {
            decisions.push(ReconciliationDecision {
                vm_id: wanted.vm_id.clone(),
                action: ReconciliationAction::Start,
            });
            continue;
        };

        if actual.state == wanted.state {
            continue;
        }

        let action = match (actual.state, wanted.state) {
            (SandboxState::Stopped, SandboxState::Starting) => ReconciliationAction::Start,
            (SandboxState::Ready, SandboxState::Stopping) => ReconciliationAction::Stop,
            (SandboxState::Stopped, SandboxState::Destroyed) => ReconciliationAction::Destroy,
            (_, SandboxState::Stopped) => ReconciliationAction::Stop,
            (_, SandboxState::Destroyed) => ReconciliationAction::Destroy,
            _ => ReconciliationAction::Quarantine,
        };
        decisions.push(ReconciliationDecision {
            vm_id: wanted.vm_id.clone(),
            action,
        });
    }

    decisions
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LifecycleTransition {
    pub from: SandboxState,
    pub to: SandboxState,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InvalidTransition {
    pub from: SandboxState,
    pub to: SandboxState,
}

impl fmt::Display for InvalidTransition {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            formatter,
            "invalid lifecycle transition: {:?} -> {:?}",
            self.from, self.to
        )
    }
}

impl std::error::Error for InvalidTransition {}

impl SandboxState {
    pub fn transition(self, next: SandboxState) -> Result<LifecycleTransition, InvalidTransition> {
        let allowed = matches!(
            (self, next),
            (SandboxState::Requested, SandboxState::Validating)
                | (SandboxState::Validating, SandboxState::Reserved)
                | (SandboxState::Validating, SandboxState::Failed)
                | (SandboxState::Reserved, SandboxState::Preparing)
                | (SandboxState::Reserved, SandboxState::Failed)
                | (SandboxState::Preparing, SandboxState::Starting)
                | (SandboxState::Preparing, SandboxState::Failed)
                | (SandboxState::Starting, SandboxState::Ready)
                | (SandboxState::Starting, SandboxState::Failed)
                | (SandboxState::Ready, SandboxState::Stopping)
                | (SandboxState::Ready, SandboxState::Failed)
                | (SandboxState::Stopping, SandboxState::Stopped)
                | (SandboxState::Stopping, SandboxState::Failed)
                | (SandboxState::Stopped, SandboxState::Starting)
                | (SandboxState::Stopped, SandboxState::Destroyed)
                | (SandboxState::Stopped, SandboxState::Failed)
                | (_, SandboxState::Failed)
                | (SandboxState::Failed, SandboxState::Destroyed)
        );

        if allowed {
            Ok(LifecycleTransition {
                from: self,
                to: next,
            })
        } else {
            Err(InvalidTransition {
                from: self,
                to: next,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{ReconciliationAction, SandboxRecord, SandboxState, reconcile};

    #[test]
    fn accepts_documented_lifecycle() {
        let mut state = SandboxState::Requested;
        for next in [
            SandboxState::Validating,
            SandboxState::Reserved,
            SandboxState::Preparing,
            SandboxState::Starting,
            SandboxState::Ready,
            SandboxState::Stopping,
            SandboxState::Stopped,
            SandboxState::Destroyed,
        ] {
            state = state.transition(next).expect("transition").to;
        }
    }

    #[test]
    fn rejects_invalid_transition() {
        assert!(
            SandboxState::Requested
                .transition(SandboxState::Ready)
                .is_err()
        );
    }

    #[test]
    fn reconciliation_quarantines_unknown_resources() {
        let decisions = reconcile(
            &[],
            &[SandboxRecord {
                vm_id: "unknown-1".to_string(),
                state: SandboxState::Ready,
            }],
            true,
        );

        assert_eq!(decisions[0].action, ReconciliationAction::Quarantine);
    }

    #[test]
    fn reconciliation_starts_missing_desired_resources() {
        let decisions = reconcile(
            &[SandboxRecord {
                vm_id: "sandbox-1".to_string(),
                state: SandboxState::Ready,
            }],
            &[],
            false,
        );

        assert_eq!(decisions[0].action, ReconciliationAction::Start);
    }
}
