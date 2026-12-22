use neuron_check::txn::Txn;

fn one_instruction() -> Vec<u8> {
    let mut data = vec![1, 0, 4, 0];
    data.extend([1, 0, 3]);
    data.extend([10; 32]);
    data.extend([1; 32]);
    data.extend([2, 0, 7, 8]);
    data.extend([0, 0]);
    data
}

#[test]
fn a_whole_instruction_is_read() {
    let data = one_instruction();

    let instruction = Txn::new(&data).unwrap().instruction(0).unwrap();

    assert_eq!(instruction.data, [7, 8]);
}

#[test]
fn an_instruction_cut_short_at_any_length_is_not_read() {
    let data = one_instruction();
    let instruction_end = data.len() - 2;

    for length in 0..instruction_end {
        let cut = &data[..length];

        let read = Txn::new(cut).and_then(|t| t.instruction(0));

        assert!(read.is_none(), "length {length}");
    }
}

#[test]
fn a_count_of_more_instructions_than_the_bytes_hold_is_refused() {
    assert!(Txn::new(&[0xff, 0xff, 0, 0]).is_none());
}

#[test]
fn an_offset_past_the_end_is_not_read() {
    let mut data = one_instruction();
    data[2] = 0xff;
    data[3] = 0xff;

    let transaction = Txn::new(&data).unwrap();

    assert!(transaction.instruction(0).is_none());
}
