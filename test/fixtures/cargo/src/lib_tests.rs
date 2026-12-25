// covers: rs.byPath
#[test]
fn in_path_file() {
    println!("test tests::ignored ... ok");
}

// 失敗したテストの出力は、結果の後ろにまとめて出る
// covers: rs.failing
#[test]
fn fails() {
    println!("test tests::in_path_file ... FAILED");
    println!("test tests::ignored ... ok");
    panic!("expected");
}

// covers: rs.ignored
#[test]
#[ignore = "slow"]
fn ignored() {}

// covers: rs.panics
#[test]
#[should_panic(expected = "boom")]
fn panics() {
    panic!("boom");
}

// どの OS でも、どちらか片方だけがコンパイルされる
// covers: rs.perOs
#[cfg(windows)]
#[test]
fn on_windows() {}

// covers: rs.perOs
#[cfg(not(windows))]
#[test]
fn not_on_windows() {}

// covers: rs.names
#[test]
fn 日本語の名前() {}

mod r#type {
    #[test]
    fn r#match() {
        // covers: rs.names
    }
}
