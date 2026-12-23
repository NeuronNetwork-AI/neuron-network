#![cfg(unix)]

mod announced;
mod common;

use announced::Announced;

struct LargestFile(libc::rlimit);

impl LargestFile {
    fn of(bytes: u64) -> LargestFile {
        let mut before = libc::rlimit {
            rlim_cur: 0,
            rlim_max: 0,
        };
        unsafe {
            libc::signal(libc::SIGXFSZ, libc::SIG_IGN);
            assert_eq!(libc::getrlimit(libc::RLIMIT_FSIZE, &mut before), 0);
            let limited = libc::rlimit {
                rlim_cur: bytes as libc::rlim_t,
                rlim_max: before.rlim_max,
            };
            assert_eq!(libc::setrlimit(libc::RLIMIT_FSIZE, &limited), 0);
        }
        LargestFile(before)
    }
}

impl Drop for LargestFile {
    fn drop(&mut self) {
        unsafe { libc::setrlimit(libc::RLIMIT_FSIZE, &self.0) };
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_piece_cut_short_by_a_failed_write_is_cut_back_and_can_be_sent_again() {
    let Some(sending) = Announced::new("upload-failed-write").await else {
        return;
    };
    assert_eq!(sending.send_piece(0, 50_000).await.0, 200);
    let disk = LargestFile::of(200_000);

    let first = sending.send_piece(50_000, 300_000).await;
    let again = sending.send_piece(50_000, 300_000).await;
    let left = std::fs::metadata(sending.partial()).unwrap().len();
    drop(disk);
    let healed = sending.send_piece(50_000, 300_000).await;

    assert_eq!((first.0, first.1["error"].as_str()), (507, Some("disk")));
    assert_eq!((again.0, again.1["error"].as_str()), (507, Some("disk")));
    assert_eq!(left, 50_000);
    assert_eq!((healed.0, healed.1["have"].as_u64()), (200, Some(300_000)));
    assert!(std::fs::read(sending.partial()).unwrap() == sending.file[..300_000]);
}
