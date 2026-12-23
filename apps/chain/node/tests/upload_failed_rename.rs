mod announced;
mod common;

use announced::Announced;

#[tokio::test(flavor = "multi_thread")]
async fn a_last_piece_that_cannot_be_put_in_place_is_taken_back_and_asked_for_again() {
    let Some(sending) = Announced::new("upload-failed-rename").await else {
        return;
    };
    let end = sending.file.len();
    assert_eq!(sending.send_piece(0, 150_000).await.0, 200);
    std::fs::create_dir_all(sending.whole().join("in-the-way")).unwrap();

    let first = sending.send_piece(150_000, end).await;
    let left = std::fs::metadata(sending.partial()).unwrap().len();
    let again = sending.send_piece(150_000, end).await;
    std::fs::remove_dir_all(sending.whole()).unwrap();
    let healed = sending.send_piece(150_000, end).await;

    assert_eq!((first.0, first.1["error"].as_str()), (507, Some("disk")));
    assert_eq!(left, 150_000);
    assert_eq!((again.0, again.1["error"].as_str()), (507, Some("disk")));
    assert_eq!(healed.0, 200, "{}", healed.1);
    assert!(std::fs::read(sending.whole()).unwrap() == sending.file);
}
