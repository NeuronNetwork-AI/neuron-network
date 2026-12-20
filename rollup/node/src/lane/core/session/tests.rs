use super::*;

const MAX_BYTES: usize = 10;

fn request(conversation: u8, model: u8) -> Request {
    Request {
        conversation: Pubkey::new_from_array([conversation; 32]),
        state: Conversation {
            waiting: true,
            last_ended: 0,
            bump: 0,
            owner: Pubkey::default(),
            model: Pubkey::new_from_array([model; 32]),
            id: 0,
            capacity: 10,
            answered: 0,
            vocab: 512,
            bos: 1,
            temp_q16: 0,
            min_p_q16: 0,
            repeat_q16: 0,
            repeat_window: 0,
            rng: 0,
            request_slot: 1,
            max_new: 5,
            read: 2,
            held: 0,
            last_answer_slot: 0,
            last_fingerprint: [0; 32],
            tokens: vec![1, 300],
        },
    }
}

#[test]
fn a_kept_session_is_given_once_and_only_for_its_model() {
    let mut cache = SessionCache::new(MAX_BYTES);
    cache.put(&request(1, 7), vec![4; 3]);
    assert_eq!(cache.take(&request(1, 7)), Some(vec![4; 3]));
    assert_eq!(cache.take(&request(1, 7)), None);
    cache.put(&request(1, 7), vec![4; 3]);
    assert_eq!(cache.take(&request(1, 8)), None);
}

#[test]
fn the_session_used_longest_ago_goes_when_memory_runs_out() {
    let mut cache = SessionCache::new(MAX_BYTES);
    cache.put(&request(1, 7), vec![1; 5]);
    cache.put(&request(2, 7), vec![2; 5]);
    let first = cache.take(&request(1, 7)).unwrap();
    cache.put(&request(1, 7), first);
    cache.put(&request(3, 7), vec![3; 1]);
    assert_eq!(cache.take(&request(2, 7)), None);
    assert_eq!(cache.take(&request(1, 7)), Some(vec![1; 5]));
    assert_eq!(cache.take(&request(3, 7)), Some(vec![3; 1]));
}

#[test]
fn a_session_bigger_than_the_memory_is_not_kept_and_pushes_nothing_out() {
    let mut cache = SessionCache::new(MAX_BYTES);
    cache.put(&request(1, 7), vec![1; 1]);
    cache.put(&request(2, 7), vec![2; MAX_BYTES + 1]);
    assert_eq!(cache.take(&request(2, 7)), None);
    assert_eq!(cache.take(&request(1, 7)), Some(vec![1; 1]));
}

#[test]
fn a_session_put_again_counts_its_memory_once() {
    let mut cache = SessionCache::new(MAX_BYTES);
    cache.put(&request(1, 7), vec![1; 5]);
    cache.put(&request(2, 7), vec![2; 5]);
    cache.put(&request(2, 7), vec![3; 5]);
    assert_eq!(cache.take(&request(1, 7)), Some(vec![1; 5]));
    assert_eq!(cache.take(&request(2, 7)), Some(vec![3; 5]));
}
