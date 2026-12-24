// lib と同じファイルを読み込むので、shipping のテストは 2 回動く
mod shipping;

fn main() {
    println!("{}", shipping::fee(1));
}
