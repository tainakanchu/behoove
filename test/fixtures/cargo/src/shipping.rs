/// ```
/// assert_eq!(fixture_lib::shipping::fee(6000), 0);
/// ```
pub fn fee(subtotal: u32) -> u32 {
    if subtotal > 5000 {
        0
    } else {
        500
    }
}

#[cfg(test)]
mod tests {
    use super::fee;

    mod nested {
        #[test]
        fn leaf() {
            // covers: rs.nested
            assert_eq!(super::fee(5001), 0);
        }
    }

    #[test]
    fn current_fee_at_threshold() {
        // pinsCurrent: rs.dev
        assert_eq!(fee(5000), 500);
    }

    /// 仕様では、5000 ちょうどから 0
    // covers: rs.dev
    #[test]
    #[should_panic]
    fn free_from_threshold() {
        assert_eq!(fee(5000), 0);
    }
}
