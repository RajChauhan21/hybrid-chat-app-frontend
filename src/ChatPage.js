import React, { useState, useRef, useEffect } from 'react';
import SockJS from 'sockjs-client';
import { Client } from '@stomp/stompjs';

const ChatPage = () => {
  // State management
  const [messages, setMessages] = useState([]);


  const [chatHistories, setChatHistories] = useState({});
  const [newMessage, setNewMessage] = useState('');
  const [stompClient, setStompClient] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [myUsername, setMyUsername] = useState('');
  const [activeChat, setActiveChat] = useState(null);
  const [chatMode, setChatMode] = useState('individual');

  // Individual chat state
  const [friendUsername, setFriendUsername] = useState('');
  const [individualConversations, setIndividualConversations] = useState([]);

  // Group chat state - FIXED: Enhanced group management
  const [groups, setGroups] = useState([]);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [groupMembers, setGroupMembers] = useState({}); // { groupId: [members] }
  const [activeSubscriptions, setActiveSubscriptions] = useState(new Set()); // Track subscriptions

  const messagesEndRef = useRef(null);

  useEffect(() => {
    const handleBeforeUnload = () => {
      // Notify backend to remove user from all groups
      if (stompClient && isConnected && myUsername) {
        stompClient.publish({
          destination: '/app/group.leaveAll',
          body: JSON.stringify({ username: myUsername })
        });
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [stompClient, isConnected, myUsername]);


  // WebSocket connection - FIXED: Better connection management
  useEffect(() => {
    return () => {
      if (stompClient) {
        stompClient.deactivate();
      }
    };
  }, [stompClient]);
  // Update the connectWebSocket function - fix the group connection logic

  useEffect(() => {
    console.log('📊 Current groups with unread counts:', groups);
    console.log('📊 Current individual conversations:', individualConversations);
  }, [groups, individualConversations]);


  const connectWebSocket = () => {
    if (!myUsername) {
      alert('Please set your username first');
      return;
    }

    // Remove the group requirement check here - allow connection without active group
    console.log('🔄 Connecting as user:', myUsername);

    const socket = new SockJS('http://localhost:8081/webSocket');
    const client = new Client({
      webSocketFactory: () => socket,
      debug: (str) => console.log('STOMP: ' + str),
      reconnectDelay: 5000,
      heartbeatIncoming: 4000,
      heartbeatOutgoing: 4000,
    });

    client.onConnect = (frame) => {
      console.log('✅ Connected: ' + frame);
      setIsConnected(true);

      // Always subscribe to individual messages
      const individualSubscription = client.subscribe(
        `/topic/messages/${myUsername}`,
        (message) => {
          console.log('📨 Individual message received:', message.body);
          try {
            const chatMessage = JSON.parse(message.body);
            handleIncomingMessage(chatMessage);
          } catch (error) {
            console.error('❌ Error parsing individual message:', error);
          }
        }
      );
      console.log('✅ Individual subscription:', individualSubscription);

      // Subscribe to active group if it exists
      if (activeChat?.type === 'group') {
        subscribeToGroup(client, activeChat.id);
      }

      setTimeout(() => {
        console.log('🧪 Testing subscriptions...');
      }, 1000);
    };

    client.onStompError = (frame) => {
      console.error('❌ STOMP Error:', frame);
      setIsConnected(false);
    };

    client.onWebSocketError = (error) => {
      console.error('❌ WebSocket Error:', error);
      setIsConnected(false);
    };

    client.activate();
    setStompClient(client);
  };

  const uniqueId = () => {
    return crypto.randomUUID ? crypto.randomUUID() :
      Date.now() + '-' + Math.random().toString(36).substr(2, 9) + '-' + performance.now().toString(36).replace('.', '');
  };

  const updateGroupMembers = (groupId, members) => {
    console.log(`🔄 Updating members for group ${groupId}:`, members);

    setGroupMembers(prev => ({
      ...prev,
      [groupId]: members
    }));

    // Also update the groups list to show correct member count
    setGroups(prev => prev.map(group =>
      group.id === groupId
        ? { ...group, members: members.length }
        : group
    ));
  };


  // Update the subscribeToGroup function - fix group message handling
  const subscribeToGroup = (client, groupId) => {
    if (!client || !client.connected) {
      console.error('❌ STOMP client not connected');
      return;
    }

    // But only add new subscriptions if they don't exist
    if (activeSubscriptions.has(groupId)) {
      console.log(`✅ Already subscribed to group: ${groupId}`);
      return;
    }

    // Unsubscribe from previous group first to avoid duplicates
    // unsubscribeFromAllGroups(client);

    // const groupSubscription = client.subscribe(
    //   `/topic/group/${groupId}`,
    //   (message) => {
    //     console.log(`📨 Message for group ${groupId}:`, message.body);
    //     try {
    //       const chatMessage = JSON.parse(message.body);
    //       // Remove the sender check - handle all messages including our own for consistency
    //       if (activeChat?.id === groupId && chatMessage.sender !== myUsername) {
    //         handleIncomingMessage(chatMessage);
    //       }
    //     } catch (error) {
    //       console.error('❌ Error parsing group message:', error);
    //     }
    //   }
    // );

    const groupSubscription = client.subscribe(
      `/topic/group/${groupId}`,
      (message) => {
        console.log(`📨 Message for group ${groupId}:`, message.body);
        try {
          const chatMessage = JSON.parse(message.body);

          // 🔥 CRITICAL: Only process if this message is for the CURRENT active group
          if (activeChat?.id === groupId && chatMessage.groupId === groupId) {
            console.log(`✅ Processing message for active group: ${groupId}`);
            handleIncomingMessage(chatMessage);
          } else {
            console.log(`🔕 Ignoring message - active: ${activeChat?.id}, message: ${chatMessage.groupId}`);
          }
        } catch (error) {
          console.error('❌ Error parsing group message:', error);
        }
      }
    );
    console.log('✅ Group subscription:', groupSubscription);

    // Subscribe to group members updates
    const membersSubscription = client.subscribe(
      `/topic/group/${groupId}/members`,
      (message) => {
        console.log(`👥 Members update for group ${groupId}:`, message.body);
        try {
          const membersData = JSON.parse(message.body);
          updateGroupMembers(groupId, membersData.members || []);
        } catch (error) {
          console.error('❌ Error parsing members update:', error);
        }
      }
    );

    console.log('✅ Members subscription:', membersSubscription);
    console.log(`✅ Subscribed to group: ${groupId}`);
    setActiveSubscriptions(prev => new Set([...prev, groupId]));

    // Request current group members
    requestGroupMembers(groupId);
  };

  // Update the requestGroupMembers function - include username
  const requestGroupMembers = (groupId) => {
    if (stompClient && stompClient.connected) {
      stompClient.publish({
        destination: '/app/group.members',
        body: JSON.stringify({
          groupId: groupId,
          username: myUsername, // Add username here
          action: 'GET_MEMBERS'
        })
      });
    }
  };

  // Update the handleIncomingMessage function - fix group message detection
  // const handleIncomingMessage = (chatMessage) => {
  //   console.log(`🎯 INCOMING - Active: ${activeChat?.id}, Message for: ${chatMessage.groupId || chatMessage.sender}`);
  //   console.log('🔄 Processing incoming message:', chatMessage);

  //   const isMyMessage = chatMessage.sender === myUsername;
  //   const isGroupMessage = chatMessage.groupId; // Check for groupId instead of type
  //   const targetId = isGroupMessage ? chatMessage.groupId : chatMessage.sender;

  //   const newMsg = {
  //     id: uniqueId(),
  //     text: chatMessage.content,
  //     sender: isMyMessage ? myUsername : (isGroupMessage ? chatMessage.sender : chatMessage.sender),
  //     senderName: chatMessage.sender,
  //     timestamp: chatMessage.timestamp ? new Date(chatMessage.timestamp) : new Date(),
  //     avatar: isMyMessage ? '👤' : (isGroupMessage ? '👥' : '👤'),
  //     isGroup: isGroupMessage
  //   };

  //   // Always save to chat history
  //   setChatHistories(prev => ({
  //     ...prev,
  //     [targetId]: [...(prev[targetId] || []), newMsg]
  //   }));


  //   console.log('➕ Adding new message to state:', newMsg);

  //   // Only add to current messages if this is the active chat
  //   const isForActiveChat = (isGroupMessage && activeChat?.id === chatMessage.groupId) ||
  //     (!isGroupMessage && activeChat?.id === chatMessage.sender);


  //   if (isForActiveChat) {
  //     console.log('➕ Adding to active chat:', newMsg);
  //     setMessages(prev => [...prev, newMsg]);
  //   }
  //   else {
  //     console.log('💾 Saved to history (inactive chat):', targetId);

  //     // Update unread counts
  //     if (isGroupMessage) {
  //       setGroups(prev => prev.map(group =>
  //         group.id === chatMessage.groupId
  //           ? {
  //             ...group,
  //             unread: (group.unread || 0) + 1,
  //             lastMessage: chatMessage.content // Also update last message
  //           }
  //           : group
  //       ));
  //     } else {
  //       // For individual messages - increment unread count and update last message
  //       setIndividualConversations(prev => prev.map(conv =>
  //         conv.friendUsername === chatMessage.sender
  //           ? {
  //             ...conv,
  //             unread: (conv.unread || 0) + 1,
  //             lastMessage: chatMessage.content,
  //             timestamp: new Date() // Update timestamp for sorting
  //           }
  //           : conv
  //       ));

  //       // const existingConv = individualConversations.find(conv => conv.friendUsername === chatMessage.sender);
  //       // if (!existingConv && !isMyMessage) {
  //       //   const newConversation = {
  //       //     friendUsername: chatMessage.sender,
  //       //     lastMessage: chatMessage.content,
  //       //     unread: 1,
  //       //     timestamp: new Date()
  //       //   };
  //       //   setIndividualConversations(prev => [...prev, newConversation]);
  //       // }
  //     }
  //   }


  //   // Update conversations for individual chats
  //   // if (!isGroupMessage && activeChat?.id !== chatMessage.sender) {
  //   //   setIndividualConversations(prev => prev.map(conv =>
  //   //     conv.friendUsername === chatMessage.sender
  //   //       ? { ...conv, unread: (conv.unread || 0) + 1, lastMessage: chatMessage.content }
  //   //       : conv
  //   //   ));
  //   // }
  // };

  const handleIncomingMessage = (chatMessage) => {
    console.log('🔄 Processing incoming message:', chatMessage);

    const isMyMessage = chatMessage.sender === myUsername;
    const isGroupMessage = chatMessage.groupId;
    const targetId = isGroupMessage ? chatMessage.groupId : chatMessage.sender;

    // 🔥 CRITICAL: Check if this message belongs to the currently active chat
    const isForActiveChat =
      (isGroupMessage && activeChat?.id === chatMessage.groupId) ||
      (!isGroupMessage && activeChat?.id === chatMessage.sender);

    console.log(`🎯 Message check - Active: ${activeChat?.id}, Message: ${targetId}, ForActive: ${isForActiveChat}`);

    const newMsg = {
      id: uniqueId(),
      text: chatMessage.content,
      sender: isMyMessage ? 'user' : (isGroupMessage ? chatMessage.sender : chatMessage.sender),
      senderName: chatMessage.sender,
      timestamp: chatMessage.timestamp ? new Date(chatMessage.timestamp) : new Date(),
      avatar: isMyMessage ? '👤' : (isGroupMessage ? '👥' : '👤'),
      isGroup: isGroupMessage
    };

    // Always save to chat history
    setChatHistories(prev => ({
      ...prev,
      [targetId]: [...(prev[targetId] || []), newMsg]
    }));

    if (isForActiveChat) {
      console.log('➕ Adding to active chat:', newMsg);
      setMessages(prev => [...prev, newMsg]);
    } else {
      console.log('💾 Saved to history (inactive chat):', targetId);

      // 🔥 IMPORTANT: DO NOT change activeChat - just update unread counts

      // Update unread counts for inactive chats
      if (isGroupMessage) {
        setGroups(prev => prev.map(group =>
          group.id === chatMessage.groupId
            ? {
              ...group,
              unread: (group.unread || 0) + 1,
              lastMessage: chatMessage.content
            }
            : group
        ));
      }
      else {
        setIndividualConversations(prev => prev.map(conv =>
          conv.friendUsername === chatMessage.sender
            ? {
              ...conv,
              unread: (conv.unread || 0) + 1,
              lastMessage: chatMessage.content,
              timestamp: new Date()
            }
            : conv
        ));
      }
    }
  };

  const updateConversationLastMessage = (friendUsername, message) => {
    setIndividualConversations(prev => prev.map(conv =>
      conv.friendUsername === friendUsername
        ? {
          ...conv,
          lastMessage: message,
          timestamp: new Date()
        }
        : conv
    ));
  };

  // Update the handleSendMessage function - fix destination for individual chats
  const handleSendMessage = (e) => {
    e.preventDefault();
    if (newMessage.trim() === '') return;
    if (!stompClient || !isConnected) {
      alert('Not connected to chat server');
      return;
    }

    let chatMessage;
    let destination;

    if (chatMode === 'individual' && activeChat) {
      chatMessage = {
        sender: myUsername,
        receiver: activeChat.id,
        content: newMessage,
        type: 'CHAT',
        timestamp: new Date().toISOString()
      };
      destination = '/app/test';
    } else if (chatMode === 'group' && activeChat) {
      chatMessage = {
        sender: myUsername,
        groupId: activeChat.id,
        content: newMessage,
        type: 'GROUP_CHAT',
        timestamp: new Date().toISOString()
      };
      destination = '/app/group-chat';
    } else {
      alert('Please select a friend or group first');
      return;
    }

    // Send message via WebSocket
    stompClient.publish({
      destination: destination,
      body: JSON.stringify(chatMessage)
    });

    // Add message to local state immediately for better UX
    const userMessage = {
      id: uniqueId(),
      text: newMessage,
      sender: 'user',
      timestamp: new Date(),
      avatar: '👤',
      isGroup: chatMode === 'group'
    };

    // Save to chat history
    setChatHistories(prev => ({
      ...prev,
      [activeChat.id]: [...(prev[activeChat.id] || []), userMessage]
    }));


    setMessages(prev => [...prev, userMessage]);
    setNewMessage('');

    // Update last message in conversations
    if (chatMode === 'individual' && activeChat) {
      updateConversationLastMessage(activeChat.id, newMessage);
    }
  };

  const setUsername = () => {
    const username = prompt('Enter your username:');
    if (username && username.trim()) {
      setMyUsername(username.trim());
    }
  };

  // Update the createNewGroup function - remove manual member addition
  const createNewGroup = () => {
    if (newGroupName.trim()) {
      const newGroup = {
        id: newGroupName.toLowerCase().replace(/\s+/g, '-'), // Cleaner ID generation
        name: newGroupName,
        unread: 0
      };

      setGroups(prev => [...prev, newGroup]);
      setNewGroupName('');
      setShowCreateGroup(false);

      // Auto-join the new group - backend will handle member addition
      joinGroup(newGroup);
    }
  };



  // Update the joinGroup function - better connection handling
  const joinGroup = (group) => {

    if (activeChat) {
      setChatHistories(prev => ({
        ...prev,
        [activeChat.id]: messages // Save current messages to history
      }));
    }

    // Load chat history for the new group (or initialize if new)
    const groupHistory = chatHistories[group.id] || [{
      id: 1,
      text: `Joined group: ${group.name}`,
      sender: 'system',
      timestamp: new Date(),
      avatar: '💬'
    }];


    // Clear previous messages when switching groups
    setMessages(groupHistory);

    setChatMode('group');

    setActiveChat({
      type: 'group',
      id: group.id,
      name: group.name
    });

    // Reset unread count when joining
    setGroups(prev => prev.map(g =>
      g.id === group.id ? { ...g, unread: 0 } : g
    ));

    // If connected, subscribe and notify server
    if (isConnected && stompClient) {
      subscribeToGroup(stompClient, group.id);

      // Notify server about joining
      stompClient.publish({
        destination: '/app/group.join',
        body: JSON.stringify({
          groupId: group.id,
          username: myUsername,
          action: 'JOIN'
        })
      });
    } else if (myUsername) {
      // If not connected but have username, connect first
      connectWebSocket();
    }
  };

  const startIndividualChat = (friend = null) => {
    let friendToChatWith = friend;

    if (!friendToChatWith) {
      friendToChatWith = prompt('Enter friend username to chat with:');
      if (!friendToChatWith || !friendToChatWith.trim()) return;
      friendToChatWith = friendToChatWith.trim();
    }

    if (activeChat) {
      setChatHistories(prev => ({
        ...prev,
        [activeChat.id]: messages
      }));
    }

    // Load or initialize chat history for this friend
    const friendHistory = chatHistories[friendToChatWith];
    console.log(friendHistory);
    setMessages(friendHistory);

    // Add to conversations if not already there
    const existingConv = individualConversations.find(conv => conv.friendUsername === friendToChatWith);
    if (!existingConv) {
      const newConversation = {
        friendUsername: friendToChatWith,
        lastMessage: 'Start chatting...',
        unread: 0,
        timestamp: new Date()
      };
      setIndividualConversations(prev => [...prev, newConversation]);
    } else {
      // Reset unread count when opening conversation
      setIndividualConversations(prev => prev.map(conv =>
        conv.friendUsername === friendToChatWith
          ? { ...conv, unread: 0 }
          : conv
      ));
    }

    setChatMode('individual');
    setActiveChat({
      type: 'individual',
      id: friendToChatWith,
      name: friendToChatWith
    });


    // setMessages([{
    //   id: 1,
    //   text: `Started individual chat with ${friendToChatWith}`,
    //   sender: 'system',
    //   timestamp: new Date(),
    //   avatar: '💬'
    // }]);

    // setChatMode('individual');
    // setActiveChat({
    //   type: 'individual',
    //   id: friendToChatWith,
    //   name: friendToChatWith
    // });
  };

  // Group Chat Functions
  const leaveGroup = () => {
    if (activeChat && activeChat.type === 'group') {
      // Notify server about leaving
      if (isConnected && stompClient) {
        stompClient.publish({
          destination: '/app/group.leave',
          body: JSON.stringify({
            groupId: activeChat.id,
            username: myUsername,
            action: 'LEAVE'
          })
        });
      }

      setMessages(prev => [...prev, {
        id: uniqueId(),
        text: `Left group: ${activeChat.name}`,
        sender: 'system',
        timestamp: new Date(),
        avatar: '💬'
      }]);

      // Unsubscribe from group
      if (stompClient) {
        // unsubscribeFromAllGroups(stompClient);
        setActiveSubscriptions(new Set());
      }

      setActiveChat(null);
    }
  };

  // Unsubscribe function
  const unsubscribeFromAllGroups = (client) => {
    activeSubscriptions.forEach(groupId => {
      client.unsubscribe(`/topic/group/${groupId}`);
      client.unsubscribe(`/topic/group/${groupId}/members`);
      console.log(`🔴 Unsubscribed from group: ${groupId}`);
    });
    setActiveSubscriptions(new Set());
  };

  const testSimpleMessage = () => {
    if (!stompClient || !isConnected) {
      console.error('Not connected');
      return;
    }

    const testMessage = {
      sender: myUsername,
      content: 'TEST MESSAGE',
      timestamp: new Date().toISOString()
    };

    console.log('🧪 Sending test message:', testMessage);

    stompClient.publish({
      destination: '/app/test',
      body: JSON.stringify(testMessage)
    });

    console.log('✅ Test message sent');
  };

  const disconnectWebSocket = () => {
    if (stompClient) {
      stompClient.deactivate();
      setStompClient(null);
      setIsConnected(false);
      setActiveSubscriptions(new Set());
    }
  };

  const removeConversation = (friendUsername, e) => {
    e.stopPropagation(); // Prevent triggering the chat start
    setIndividualConversations(prev => prev.filter(conv => conv.friendUsername !== friendUsername));

    // If the removed conversation was active, clear active chat
    if (activeChat?.id === friendUsername) {
      setActiveChat(null);
      setMessages([{
        id: 1,
        text: "Select a chat to start messaging",
        sender: "system",
        timestamp: new Date(),
        avatar: "💬"
      }]);
    }
  };

  // Update the isConnectEnabled function - remove group requirement
  const isConnectEnabled = () => {
    if (!myUsername) return false;
    return true; // Allow connection with just username
  };

  // Add auto-connect effect for group mode
  useEffect(() => {
    if (chatMode === 'group' && activeChat && !isConnected && myUsername) {
      console.log('🔄 Auto-connecting for group chat...');
      connectWebSocket();
    }
  }, [chatMode, activeChat]);

  // UI Helper Functions
  const formatTime = (date) => {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const formatDate = (date) => {
    return date.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  };

  const getChatHeader = () => {
    if (!activeChat) return 'Select a chat';

    if (activeChat.type === 'individual') {
      return `Chat with ${activeChat.name}`;
    } else {
      return `${activeChat.name} (Group)`;
    }
  };

  const getStatusText = () => {
    if (!isConnected) return 'Disconnected';
    if (!activeChat) return 'Online - Select a chat';
    if (activeChat.type === 'individual') return 'Online';

    const members = groupMembers[activeChat.id] || [];
    return `${members.length} members online`;
  };

  // Scroll to bottom function
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Update the group members display in the header to handle empty state
  {
    return (
      <div className="container-fluid vh-100 bg-light">
        <div className="row h-100">
          {/* Sidebar */}
          <div className="col-md-4 col-lg-3 d-none d-md-block bg-white border-end">
            <div className="d-flex flex-column h-100">
              {/* Header */}
              <div className="p-3 border-bottom">
                <div className="d-flex justify-content-between align-items-center">
                  <h4 className="mb-0 text-primary">Messages</h4>
                  <span className={`badge ${isConnected ? 'bg-success' : 'bg-danger'}`}>
                    {isConnected ? '🟢' : '🔴'}
                  </span>
                </div>
                <button
                  onClick={testSimpleMessage}
                  className="btn btn-warning btn-sm mt-2"
                >
                  🧪 Test Send
                </button>
                {/* Chat Mode Toggle */}
                <div className="btn-group w-100 mt-3" role="group">
                  <button
                    type="button"
                    className={`btn btn-sm ${chatMode === 'individual' ? 'btn-primary' : 'btn-outline-primary'}`}
                    onClick={() => setChatMode('individual')}
                  >
                    👤 Individual
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${chatMode === 'group' ? 'btn-success' : 'btn-outline-success'}`}
                    onClick={() => setChatMode('group')}
                  >
                    👥 Group
                  </button>
                </div>
              </div>

              {/* User Info */}
              <div className="p-3 border-bottom">
                <div className="mb-3">
                  <small className="text-muted d-block">Your Username</small>
                  <div className="d-flex align-items-center justify-content-between">
                    <strong className="text-truncate">{myUsername || 'Not set'}</strong>
                    <button
                      className="btn btn-sm btn-outline-primary ms-2 flex-shrink-0"
                      onClick={setUsername}
                    >
                      {myUsername ? 'Change' : 'Set'}
                    </button>
                  </div>
                </div>

                <div className="d-grid gap-2">
                  {!isConnected ? (
                    <button
                      className="btn btn-success btn-sm"
                      onClick={connectWebSocket}
                      disabled={!isConnectEnabled()}
                    >
                      🔗 Connect to Chat
                    </button>
                  ) : (
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={disconnectWebSocket}
                    >
                      🔌 Disconnect
                    </button>
                  )}
                </div>
              </div>

              {/* Chat Lists */}
              <div className="flex-grow-1 overflow-auto">
                {chatMode === 'individual' ? (
                  /* Individual Chats */
                  <div>
                    <div className="p-3 border-bottom bg-light">
                      <div className="d-flex justify-content-between align-items-center">
                        <h6 className="mb-0">Individual Chats</h6>
                        <button
                          className="btn btn-sm btn-outline-primary"
                          onClick={() => startIndividualChat()}
                          disabled={!myUsername}
                        >
                          + New Chat
                        </button>
                      </div>
                    </div>

                    {/* Individual Conversations List */}
                    {individualConversations.length === 0 ? (
                      <div className="p-3 text-center text-muted">
                        <small>No conversations yet. Start a new chat!</small>
                      </div>
                    ) : (
                      individualConversations.map((conversation) => (
                        <div
                          key={conversation.friendUsername}
                          className={`p-3 border-bottom conversation-item hover-effect ${activeChat?.id === conversation.friendUsername ? 'bg-primary text-white' : ''
                            }`}
                          onClick={() => startIndividualChat(conversation.friendUsername)}
                        >
                          <div className="d-flex align-items-center">
                            <div className="avatar-circle bg-info text-white me-3">
                              👤
                            </div>
                            <div className="flex-grow-1">
                              <div className="d-flex justify-content-between align-items-start">
                                <h6 className="mb-0 fw-bold">{conversation.friendUsername}</h6>
                                <div className="d-flex align-items-center">
                                  {conversation.unread > 0 && (
                                    <span className="badge bg-danger me-2">{conversation.unread}</span>
                                  )}
                                  <button
                                    className="btn btn-sm btn-outline-danger p-0"
                                    style={{ width: '20px', height: '20px' }}
                                    onClick={(e) => removeConversation(conversation.friendUsername, e)}
                                    title="Remove conversation"
                                  >
                                    X
                                  </button>
                                </div>
                              </div>
                              <p className="mb-0 small text-truncate">
                                {conversation.lastMessage}
                              </p>
                              <small className="text-muted">
                                {formatTime(conversation.timestamp)}
                              </small>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  /* Group Chats */
                  <div>
                    <div className="p-3 border-bottom bg-light">
                      <div className="d-flex justify-content-between align-items-center">
                        <h6 className="mb-0">Group Chats</h6>
                        <button
                          className="btn btn-sm btn-outline-success"
                          onClick={() => setShowCreateGroup(true)}
                          disabled={!myUsername}
                        >
                          + New Group
                        </button>
                      </div>
                    </div>

                    {/* Create Group Modal */}
                    {showCreateGroup && (
                      <div className="p-3 border-bottom bg-light">
                        <div className="mb-2">
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            placeholder="Enter group name"
                            value={newGroupName}
                            onChange={(e) => setNewGroupName(e.target.value)}
                          />
                        </div>
                        <div className="d-flex gap-2">
                          <button
                            className="btn btn-success btn-sm flex-fill"
                            onClick={createNewGroup}
                            disabled={!newGroupName.trim()}
                          >
                            Create
                          </button>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setShowCreateGroup(false)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Groups List */}
                    {groups.length === 0 ? (
                      <div className="p-3 text-center text-muted">
                        <small>No groups yet. Create a new group!</small>
                      </div>
                    ) : (
                      groups.map((group) => (
                        <div
                          key={group.id}
                          className={`p-3 border-bottom conversation-item hover-effect ${activeChat?.id === group.id ? 'bg-success text-white' : ''
                            }`}
                          onClick={() => joinGroup(group)}
                        >
                          <div className="d-flex align-items-center">
                            <div className="avatar-circle bg-warning text-dark me-3">
                              👥
                            </div>
                            <div className="flex-grow-1">
                              <div className="d-flex justify-content-between align-items-start">
                                <h6 className="mb-0 fw-bold">{group.name}</h6>
                                <div className="d-flex align-items-center">
                                  {group.unread > 0 && (
                                    <span className="badge bg-danger me-2">{group.unread}</span>
                                  )}
                                  <small className="text-muted">
                                    {activeSubscriptions.has(group.id) ? '🟢' : '⚫'}
                                  </small>
                                </div>
                              </div>
                              <div className="d-flex justify-content-between align-items-center">
                                <p className="mb-0 small text-truncate">
                                  {(groupMembers[group.id] || []).length} members
                                </p>
                                <small>Group</small>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* User Profile */}
              <div className="p-3 border-top">
                <div className="d-flex align-items-center">
                  <div className="avatar-circle bg-primary text-white me-3">
                    {myUsername ? '👤' : '❓'}
                  </div>
                  <div className="flex-grow-1">
                    <h6 className="mb-0 fw-bold">{myUsername || 'Set Username'}</h6>
                    <small className={isConnected ? "text-success" : "text-danger"}>
                      {isConnected ? '🟢 Online' : '🔴 Offline'}
                    </small>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Main Chat Area */}
          <div className="col-12 col-md-8 col-lg-9 d-flex flex-column h-100">
            {/* Chat Header */}
            <div className="p-3 bg-white border-bottom">
              <div className="d-flex align-items-center justify-content-between">
                <div className="d-flex align-items-center">
                  <div className={`avatar-circle me-3 ${activeChat?.type === 'group' ? 'bg-warning text-dark' : 'bg-info text-white'
                    }`}>
                    {activeChat?.type === 'group' ? '👥' : '👤'}
                  </div>
                  <div>
                    <h5 className="mb-0 fw-bold">{getChatHeader()}</h5>
                    <small className={isConnected ? "text-success" : "text-danger"}>
                      <span className={`badge ${isConnected ? 'bg-success' : 'bg-danger'} me-1`}>●</span>
                      {getStatusText()}
                    </small>
                  </div>
                </div>

                {/* FIXED: Show group members in header */}
                {activeChat?.type === 'group' && groupMembers[activeChat.id] && (
                  <div className="text-end">
                    <small className="text-muted d-block">Online Members:</small>
                    <div className="d-flex flex-wrap gap-1 justify-content-end">
                      {groupMembers[activeChat.id].map((member, index) => (
                        <span key={index} className="badge bg-light text-dark">
                          {member}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-2">
                {activeChat?.type === 'group' && (
                  <button
                    className="btn btn-outline-danger btn-sm me-2"
                    onClick={leaveGroup}
                    title="Leave Group"
                  >
                    👋 Leave Group
                  </button>
                )}
                {activeChat?.type === 'individual' && individualConversations.find(conv => conv.friendUsername === activeChat.id) && (
                  <button
                    className="btn btn-outline-danger btn-sm me-2"
                    onClick={(e) => removeConversation(activeChat.id, e)}
                    title="Remove Conversation"
                  >
                    🗑️ Remove
                  </button>
                )}
                {isConnected ? (
                  <button
                    className="btn btn-outline-danger btn-sm"
                    onClick={disconnectWebSocket}
                    title="Disconnect"
                  >
                    🔌 Disconnect
                  </button>
                ) : (
                  <button
                    className="btn btn-outline-success btn-sm"
                    onClick={connectWebSocket}
                    disabled={!isConnectEnabled()}
                    title="Connect"
                  >
                    🔗 Connect
                  </button>
                )}
              </div>
            </div>

            {/* Messages Area */}
            <div className="flex-grow-1 overflow-auto p-3 bg-chat">
              {/* Date Separator */}

              {messages.length > 0 && (
                <div className="text-center mb-4">
                  <span className="badge bg-light text-dark px-3 py-2">
                    {formatDate(new Date())}
                  </span>
                </div>
              )}

              {!activeChat ? (
                <div className="text-center mt-5">
                  <div className="avatar-circle bg-secondary text-white mx-auto mb-3" style={{ width: '80px', height: '80px', fontSize: '2rem' }}>
                    💬
                  </div>
                  <h5 className="text-muted">Welcome to Chat App</h5>
                  <p className="text-muted">Select a conversation or start a new chat</p>
                </div>
              ) : messages.length === 0 ? (
                <div className="text-center mt-5">
                  <p className="text-muted">No messages yet. Start the conversation!</p>
                </div>
              ) : (

                messages.map((message) => (
                  <div
                    key={message.id}
                    className={`d-flex mb-4 ${message.sender === 'user' ? 'justify-content-end' :
                      message.sender === 'system' ? 'justify-content-center' : 'justify-content-start'
                      }`}
                  >
                    {message.sender === 'system' ? (
                      <div className="text-center">
                        <span className="badge bg-secondary px-3 py-2">
                          {message.text}
                        </span>
                        <small className="text-muted d-block mt-1">
                          {formatTime(message.timestamp)}
                        </small>
                      </div>
                    ) : (
                      <div
                        className={`d-flex ${message.sender === 'user' ? 'flex-row-reverse' : 'flex-row'
                          } align-items-start`}
                        style={{ maxWidth: '70%' }}
                      >
                        {/* Avatar */}
                        <div className="avatar-circle mx-2 flex-shrink-0">
                          {message.avatar}
                        </div>

                        {/* Message Bubble */}
                        <div className="flex-grow-1">
                          {message.isGroup && message.sender !== 'user' && (
                            <small className="text-muted fw-bold d-block mb-1">
                              {message.senderName}
                            </small>
                          )}
                          <div
                            className={`p-3 rounded-3 ${message.sender === 'user'
                              ? 'bg-primary text-white'
                              : 'bg-white border'
                              }`}
                          >
                            <p className="mb-0">{message.text}</p>
                          </div>
                          <small
                            className={`text-muted d-block mt-1 ${message.sender === 'user' ? 'text-end' : 'text-start'
                              }`}
                          >
                            {formatTime(message.timestamp)}
                          </small>
                        </div>
                      </div>
                    )}
                  </div>
                )))}
              <div ref={messagesEndRef} />
            </div>

            {/* Message Input */}
            <div className="p-3 bg-white border-top">
              <form onSubmit={handleSendMessage}>
                <div className="input-group">
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    title="Add attachment"
                    disabled={!isConnected || !activeChat}
                  >
                    📎
                  </button>
                  <input
                    type="text"
                    className="form-control border-0"
                    placeholder={
                      !isConnected ? "Connect to start chatting..." :
                        !activeChat ? `Select a ${chatMode} chat to start...` :
                          `Type your message... ${activeChat.type === 'group' ? '(Group)' : ''}`
                    }
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    disabled={!isConnected || !activeChat}
                  />
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    title="Add emoji"
                    disabled={!isConnected || !activeChat}
                  >
                    😊
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={!newMessage.trim() || !isConnected || !activeChat}
                  >
                    ➤
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>

        <style>{`
        .bg-chat {
          background-color: #f8f9fa;
          background-image: radial-gradient(#e3e3e3 1px, transparent 1px);
          background-size: 20px 20px;
        }
        .avatar-circle {
          width: 40px;
          height: 40px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 1.2rem;
        }
        .conversation-item:hover {
          background-color: #f8f9fa;
          cursor: pointer;
          transform: translateX(5px);
          transition: all 0.2s ease;
        }
        .conversation-item.bg-primary:hover,
        .conversation-item.bg-success:hover {
          background-color: inherit !important;
          transform: none;
        }
        .hover-effect {
          transition: all 0.2s ease;
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .d-flex.mb-4 {
          animation: fadeIn 0.3s ease;
        }
      `}</style>
      </div>
    );
  }
};

export default ChatPage;