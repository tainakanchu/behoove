mod common;

// covers: rs.integration
#[test]
fn starts() {
    assert_eq!(common::fee(), 500);
}
