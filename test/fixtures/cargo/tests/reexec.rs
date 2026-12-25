use std::process::Command;

// 子の libtest の出力が、キャプチャされずにこのテストの出力に混ざる
// covers: rs.reexec
#[test]
fn child_process_fails() {
    if std::env::var_os("CHILD").is_some() {
        panic!("planned");
    }
    let status = Command::new(std::env::current_exe().unwrap())
        .env("CHILD", "1")
        .status()
        .unwrap();
    assert!(!status.success());
}
